import "server-only";

import type { PoolClient } from "pg";

import { lockActiveAdminSession, PERMISSION_DENIED_MESSAGE } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { validDataId } from "@/lib/class-validation.mjs";
import { participantAttemptBucket } from "@/lib/participant-login-validation.mjs";
import { getPostgresPool } from "@/lib/postgres";
import { validTopicRevision as validRowRevision } from "@/lib/topic-validation.mjs";

class ControlProblem extends Error {}

function singleString(form: FormData, name: string) {
  const values = form.getAll(name);
  if (values.length !== 1 || typeof values[0] !== "string") throw new ControlProblem("Permintaan tidak valid. Muat ulang halaman.");
  return values[0];
}

/** Ambil identitas dengan kunci baris dan pastikan revisi serta periodenya masih sama dengan yang dilihat admin. */
async function lockIdentity(client: PoolClient, identityId: string, periodId: string, revision: string) {
  const row = await client.query<{ revision: string; periodId: string; username: string; loginEnabled: boolean }>(
    `SELECT xmin::text AS revision, period_id::text AS "periodId", username, login_enabled AS "loginEnabled"
     FROM participant_identities WHERE id = $1::bigint FOR UPDATE`, [identityId],
  );
  const identity = row.rows[0];
  if (!identity || identity.periodId !== periodId || identity.revision !== revision) {
    throw new ControlProblem("Data peserta sudah berubah. Muat ulang daftar sebelum mencoba lagi.");
  }
  return identity;
}

function parseIdentityForm(form: FormData) {
  const identityId = validDataId(singleString(form, "identityId"));
  const periodId = validDataId(singleString(form, "periodId"));
  const identityRevision = validRowRevision(singleString(form, "identityRevision"));
  if (!identityId || !periodId || !identityRevision) throw new ControlProblem("Data akun tidak valid. Muat ulang halaman.");
  return { identityId, periodId, identityRevision };
}

/** Admin harus tetap aktif sampai commit, sama seperti tindakan akun lain. */
async function requireAdmin(client: PoolClient, permission: "participant_accounts.manage") {
  const admin = await lockActiveAdminSession(client);
  if (!admin) throw new ControlProblem("Sesi admin sudah berakhir. Masuk kembali sebelum melanjutkan.");
  if (!adminHasPermission(admin, permission)) throw new ControlProblem(PERMISSION_DENIED_MESSAGE);
  return admin;
}

async function confirmAdminStillActive(client: PoolClient, adminId: string) {
  const stillActive = await lockActiveAdminSession(client);
  if (!stillActive || stillActive.id !== adminId) throw new ControlProblem("Sesi admin sudah berakhir. Masuk kembali sebelum melanjutkan.");
}

/**
 * Mengaktifkan atau menonaktifkan login peserta untuk satu identitas. Menonaktifkan juga
 * mengakhiri sesi yang sedang berjalan. Sandi, penempatan, dan kunci tidak diubah.
 */
export async function setParticipantLoginAccess(form: FormData): Promise<string> {
  const { identityId, periodId, identityRevision } = parseIdentityForm(form);
  const enabledRaw = singleString(form, "enabled");
  if (enabledRaw !== "1" && enabledRaw !== "0") throw new ControlProblem("Data akun tidak valid. Muat ulang halaman.");
  const enabled = enabledRaw === "1";
  const reasonEntries = form.getAll("reason");
  if (reasonEntries.length > 1) throw new ControlProblem("Data penangguhan tidak valid. Muat ulang halaman.");
  const reason = reasonEntries.length === 1 ? String(reasonEntries[0]).trim() : "";
  if (reason.length > 200) throw new ControlProblem("Alasan penangguhan maksimal 200 karakter.");
  const client = await getPostgresPool().connect();
  try {
    await client.query("BEGIN");
    const admin = await requireAdmin(client, "participant_accounts.manage");
    const identity = await lockIdentity(client, identityId, periodId, identityRevision);
    if (identity.loginEnabled === enabled) {
      await client.query("COMMIT");
      return enabled ? "Login peserta sudah aktif." : "Login peserta sudah nonaktif.";
    }
    if (!enabled) await client.query("DELETE FROM participant_sessions WHERE participant_identity_id = $1::bigint", [identityId]);
    await client.query(
      "UPDATE participant_identities SET login_enabled = $2, suspension_reason = $3 WHERE id = $1::bigint",
      [identityId, enabled, enabled || reason === "" ? null : reason],
    );
    await client.query(
      "INSERT INTO participant_password_audit(participant_identity_id, admin_id, event) VALUES($1::bigint, $2::bigint, $3)",
      [identityId, admin.id, enabled ? "enable_login" : "disable_login"],
    );
    await confirmAdminStillActive(client, admin.id);
    await client.query("COMMIT");
    return enabled ? "Login peserta diaktifkan." : "Login peserta dinonaktifkan. Sesi aktif diakhiri.";
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
}

/**
 * Reset login: mengakhiri sesi, membuka kunci login dan kunci token. Sandi tidak diubah,
 * dan status aktif/nonaktif tidak diubah.
 */
export async function resetParticipantLogin(form: FormData): Promise<string> {
  const { identityId, periodId, identityRevision } = parseIdentityForm(form);
  const client = await getPostgresPool().connect();
  try {
    await client.query("BEGIN");
    const admin = await requireAdmin(client, "participant_accounts.manage");
    // Urutan kunci sama dengan login: identitas dulu, lalu bucket login, lalu percobaan token.
    const identity = await lockIdentity(client, identityId, periodId, identityRevision);
    const bucket = participantAttemptBucket(periodId, identity.username.toLowerCase());
    await client.query("DELETE FROM participant_sessions WHERE participant_identity_id = $1::bigint", [identityId]);
    await client.query(
      "UPDATE participant_login_attempts SET failed_attempts = 0, locked_until = NULL, last_attempt_at = clock_timestamp() WHERE bucket_hash = $1",
      [bucket],
    );
    await client.query(
      "UPDATE exam_start_token_attempts SET failed_attempts = 0, locked_until = NULL, last_attempt_at = clock_timestamp() WHERE participant_identity_id = $1::bigint",
      [identityId],
    );
    await client.query(
      "INSERT INTO participant_password_audit(participant_identity_id, admin_id, event) VALUES($1::bigint, $2::bigint, 'reset_login')",
      [identityId, admin.id],
    );
    await confirmAdminStillActive(client, admin.id);
    await client.query("COMMIT");
    return "Login di-reset: sesi diakhiri dan kunci login serta token dibuka. Sandi tidak diubah.";
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
}

export function loginControlErrorMessage(error: unknown) {
  return error instanceof ControlProblem ? error.message : "Hasil perubahan belum dapat dipastikan. Periksa sesi dan koneksi, lalu muat ulang daftar.";
}
