import "server-only";

import { lockActiveAdminSession, PERMISSION_DENIED_MESSAGE } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { validDataId } from "@/lib/class-validation.mjs";
import type { AccountControl, AccountPageData, LoginLock, TokenLock } from "@/lib/participant-account-types";
import { loadIdentityListPageWithClient } from "@/lib/participant-identity-service";
import { validateParticipantUsername } from "@/lib/participant-identity-validation.mjs";
import { participantAttemptBucket } from "@/lib/participant-login-validation.mjs";
import { PARTICIPANT_PASSWORD_BATCH_SIZE } from "@/lib/participant-password-constants.mjs";
import {
  loadPasswordAuditWithClient,
  makeDisplayRow,
  pageKeyStatus,
  type PasswordPageRow,
} from "@/lib/participant-password-service";
import type { PasswordDisplayRow, PasswordPageData } from "@/lib/participant-password-types";
import { getPostgresPool } from "@/lib/postgres";
import { validTopicRevision as validRowRevision } from "@/lib/topic-validation.mjs";

class UnlockProblem extends Error {}
const BUCKET_PREFIX = Buffer.from("NusaCBT participant login v1\0", "utf8");
// Hari login dihitung menurut zona waktu operasional (WIB), bukan UTC.
const WIB = "Asia/Jakarta";
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/** Identitas, sandi tersamarkan, dan status kunci diambil dari satu snapshot. */
const PASSWORD_ROW_SQL = `SELECT i.id::text AS "identityId", s.id::text AS "studentId", s.name AS "studentName", s.nisn,
      to_char(s.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "studentVersion",
      p.id::text AS "placementId", p.class_id::text AS "classId",
      CASE WHEN p.id IS NULL THEN NULL ELSE c.level || ' ' || m.name END AS "classLabel",
      i.participant_number AS "participantNumber", i.username,
      to_char(i.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "identityVersion",
      to_char(pw.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "passwordVersion",
      pw.xmin::text AS "passwordRevision"
     FROM participant_identities i JOIN school_students s ON s.id = i.student_id
     LEFT JOIN student_class_placements p ON p.student_id = s.id AND p.period_id = i.period_id AND p.ended_at IS NULL
     LEFT JOIN school_classes c ON c.id = p.class_id LEFT JOIN school_majors m ON m.id = c.major_id
     LEFT JOIN participant_passwords pw ON pw.participant_identity_id = i.id`;

const PASSWORD_MISSING_SQL = `i.period_id = $1::bigint AND p.id IS NOT NULL AND pw.participant_identity_id IS NULL`;
const PASSWORD_ORDER_SQL = `ORDER BY lower(s.name), s.nisn, s.id`;

/**
 * Daftar identitas, sandi, dan kunci login diambil dalam satu snapshot. Daftar hanya
 * memuat halaman aktif; ringkasan dan batch dihitung di basis data.
 */
export async function loadAccountPage(
  periodId: string | null,
  options: { defaultToFirst?: boolean } | undefined,
  request: { query: string; page: number },
): Promise<AccountPageData> {
  const client = await getPostgresPool().connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const identities = await loadIdentityListPageWithClient(client, periodId, options, request);
    const keyStatus = await pageKeyStatus(client);
    const selected = identities.selected;
    let passwordRows: PasswordDisplayRow[] = [];
    let batch: PasswordPageData["batch"] = null;
    let audit: PasswordPageData["audit"] = [];
    let withPassword = 0;
    let locks: LoginLock[] = [];
    let tokenLocks: TokenLock[] = [];
    let controls: AccountControl[] = [];
    let monitor: AccountPageData["monitor"] = { loggedInToday: 0, loginDisabled: 0 };
    if (selected) {
      const pageIds = identities.rows.map((row) => row.identityId).filter((id): id is string => id !== null);
      if (pageIds.length) {
        const result = await client.query<PasswordPageRow>(
          `${PASSWORD_ROW_SQL} WHERE i.period_id = $1::bigint AND i.id = ANY($2::bigint[])`,
          [selected.id, pageIds],
        );
        passwordRows = result.rows.map((row) => makeDisplayRow(selected, row));
      }
      const missing = await client.query<PasswordPageRow>(
        `${PASSWORD_ROW_SQL} WHERE ${PASSWORD_MISSING_SQL} ${PASSWORD_ORDER_SQL} LIMIT $2`,
        [selected.id, PARTICIPANT_PASSWORD_BATCH_SIZE],
      );
      const totalMissing = (await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM participant_identities i JOIN school_students s ON s.id = i.student_id
         LEFT JOIN student_class_placements p ON p.student_id = s.id AND p.period_id = i.period_id AND p.ended_at IS NULL
         LEFT JOIN participant_passwords pw ON pw.participant_identity_id = i.id WHERE ${PASSWORD_MISSING_SQL}`,
        [selected.id],
      )).rows[0].n;
      if (totalMissing) {
        batch = {
          candidates: missing.rows.map((row) => makeDisplayRow(selected, row).candidate),
          totalMissing,
        };
      }
      withPassword = (await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM participant_identities i
         JOIN student_class_placements p ON p.student_id = i.student_id AND p.period_id = i.period_id AND p.ended_at IS NULL
         JOIN participant_passwords pw ON pw.participant_identity_id = i.id WHERE i.period_id = $1::bigint`,
        [selected.id],
      )).rows[0].n;
      audit = await loadPasswordAuditWithClient(client, selected.id);
      // Bentuk digest identik dengan participantAttemptBucket; tidak memuat
      // sandi, hash sandi, ciphertext, token sesi, atau isi kunci ke halaman.
      const result = await client.query<LoginLock>(
        `SELECT i.id::text AS "identityId", i.student_id::text AS "studentId", i.username,
          i.xmin::text AS "identityRevision", s.xmin::text AS "studentRevision", e.xmin::text AS "periodRevision",
          to_char(a.locked_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "lockedUntil"
         FROM participant_identities i
         JOIN school_students s ON s.id = i.student_id JOIN exam_periods e ON e.id = i.period_id
         JOIN participant_login_attempts a ON a.bucket_hash = sha256(
           $2::bytea || convert_to(i.period_id::text, 'UTF8') || decode('00','hex') || convert_to(lower(i.username COLLATE "C"), 'UTF8')
         )
         WHERE i.period_id = $1::bigint AND a.locked_until > statement_timestamp()`,
        [selected.id, BUCKET_PREFIX],
      );
      locks = result.rows;
      // Kunci token dibaca per periode agar notifikasi admin lengkap, bukan hanya baris yang tampil.
      tokenLocks = (await client.query<TokenLock>(
        `SELECT t.participant_identity_id::text AS "identityId",
          to_char(t.locked_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "lockedUntil"
         FROM exam_start_token_attempts t JOIN participant_identities i ON i.id = t.participant_identity_id
         WHERE i.period_id = $1::bigint AND t.locked_until > statement_timestamp()
         ORDER BY t.locked_until, t.participant_identity_id`,
        [selected.id],
      )).rows;
      const pageControlIds = identities.rows.map((row) => row.identityId).filter((id): id is string => id !== null);
      if (pageControlIds.length) {
        controls = (await client.query<AccountControl>(
          `SELECT i.id::text AS "identityId", i.xmin::text AS "identityRevision", i.login_enabled AS "loginEnabled", i.suspension_reason AS "suspensionReason",
            (i.last_login_at IS NOT NULL AND i.last_login_at >= date_trunc('day', clock_timestamp() AT TIME ZONE '${WIB}') AT TIME ZONE '${WIB}') AS "loggedInToday",
            to_char(i.last_login_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "lastLoginAt",
            EXISTS(SELECT 1 FROM participant_sessions sess WHERE sess.participant_identity_id = i.id AND sess.expires_at > clock_timestamp()) AS "hasSession"
           FROM participant_identities i WHERE i.period_id = $1::bigint AND i.id = ANY($2::bigint[])`,
          [selected.id, pageControlIds],
        )).rows;
      }
      monitor = (await client.query<{ loggedInToday: number; loginDisabled: number }>(
        `SELECT count(*) FILTER (WHERE last_login_at >= date_trunc('day', clock_timestamp() AT TIME ZONE '${WIB}') AT TIME ZONE '${WIB}')::int AS "loggedInToday",
          count(*) FILTER (WHERE NOT login_enabled)::int AS "loginDisabled"
         FROM participant_identities WHERE period_id = $1::bigint`,
        [selected.id],
      )).rows[0];
    }
    await client.query("COMMIT");
    const passwords: PasswordPageData = {
      periods: identities.periods, selected, rows: passwordRows, batch, audit, keyStatus,
      selectionMissing: identities.selectionMissing,
    };
    return { identities, passwords, locks, tokenLocks, controls, monitor, withPassword };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
}

function singleString(form: FormData, name: string) {
  const values = form.getAll(name);
  if (values.length !== 1 || typeof values[0] !== "string") throw new UnlockProblem("Permintaan tidak valid. Muat ulang halaman.");
  return values[0];
}

/**
 * Hanya membuka satu penguncian aktif, tanpa memerlukan kunci sandi dan tanpa
 * mengubah sandi/sesi/pembatas global. Audit dan update dalam satu transaksi.
 */
export async function unlockParticipantLogin(form: FormData): Promise<string> {
  const identityId = validDataId(singleString(form, "identityId"));
  const studentId = validDataId(singleString(form, "studentId"));
  const periodId = validDataId(singleString(form, "periodId"));
  const username = singleString(form, "username");
  const checkedUsername = validateParticipantUsername(username);
  const identityRevision = validRowRevision(singleString(form, "identityRevision"));
  const studentRevision = validRowRevision(singleString(form, "studentRevision"));
  const periodRevision = validRowRevision(singleString(form, "periodRevision"));
  const lockedUntil = singleString(form, "lockedUntil");
  if (!identityId || !studentId || !periodId || !checkedUsername.ok || checkedUsername.value !== username ||
      !identityRevision || !studentRevision || !periodRevision || !TIMESTAMP.test(lockedUntil)) {
    throw new UnlockProblem("Data akun tidak valid. Muat ulang halaman.");
  }
  const bucket = participantAttemptBucket(periodId, username.toLowerCase());
  const client = await getPostgresPool().connect();
  try {
    await client.query("BEGIN");
    const admin = await lockActiveAdminSession(client);
    if (!admin) throw new UnlockProblem("Sesi admin sudah berakhir. Masuk kembali sebelum melanjutkan.");
    if (!adminHasPermission(admin, "participant_accounts.manage")) throw new UnlockProblem(PERMISSION_DENIED_MESSAGE);

    // Login menahan bucket sebelum siswa/periode/identitas. Urutan yang sama
    // mencegah kebuntuan dan memastikan login yang bersamaan tidak hilang.
    const attempts = await client.query<{ active: boolean; lockedUntil: string | null }>(
      `SELECT locked_until > clock_timestamp() AS active,
        to_char(locked_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "lockedUntil"
       FROM participant_login_attempts WHERE bucket_hash=$1 FOR UPDATE`, [bucket],
    );
    if (!attempts.rowCount || !attempts.rows[0].active || attempts.rows[0].lockedUntil !== lockedUntil) {
      throw new UnlockProblem("Penguncian sudah berakhir atau berubah. Muat ulang daftar sebelum mencoba lagi.");
    }
    const student = await client.query<{ revision: string }>("SELECT xmin::text AS revision FROM school_students WHERE id=$1::bigint FOR SHARE", [studentId]);
    const period = await client.query<{ revision: string }>("SELECT xmin::text AS revision FROM exam_periods WHERE id=$1::bigint FOR SHARE", [periodId]);
    const identity = await client.query<{ revision: string; studentId: string; periodId: string; username: string }>(
      `SELECT xmin::text AS revision, student_id::text AS "studentId", period_id::text AS "periodId", username
       FROM participant_identities WHERE id=$1::bigint FOR SHARE`, [identityId],
    );
    const row = identity.rows[0];
    if (!student.rowCount || student.rows[0].revision !== studentRevision || !period.rowCount || period.rows[0].revision !== periodRevision ||
        !row || row.revision !== identityRevision || row.studentId !== studentId || row.periodId !== periodId || row.username !== username) {
      throw new UnlockProblem("Data peserta atau periode sudah berubah. Muat ulang daftar sebelum membuka kunci.");
    }
    const updated = await client.query(
      "UPDATE participant_login_attempts SET failed_attempts=0, locked_until=NULL, last_attempt_at=clock_timestamp() WHERE bucket_hash=$1 AND locked_until > clock_timestamp() RETURNING bucket_hash", [bucket],
    );
    if (!updated.rowCount) throw new UnlockProblem("Penguncian sudah berakhir. Muat ulang daftar sebelum mencoba lagi.");
    await client.query("INSERT INTO participant_password_audit(participant_identity_id,admin_id,event) VALUES($1::bigint,$2::bigint,'unlock_login')", [identityId, admin.id]);
    const stillActive = await lockActiveAdminSession(client);
    if (!stillActive || stillActive.id !== admin.id) throw new UnlockProblem("Sesi admin sudah berakhir. Masuk kembali sebelum melanjutkan.");
    await client.query("COMMIT");
    return "Kunci login peserta dibuka. Sandi tidak diubah.";
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
}

export function unlockErrorMessage(error: unknown) {
  return error instanceof UnlockProblem ? error.message : "Hasil pembukaan kunci belum dapat dipastikan. Periksa sesi dan koneksi, lalu muat ulang daftar.";
}
