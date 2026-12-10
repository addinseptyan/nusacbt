import "server-only";

import type { PoolClient } from "pg";

import { APP_TIME_ZONE_IANA, loadDefaultTimeZoneWithClient } from "@/lib/app-settings-service";
import { getPostgresPool } from "@/lib/postgres";

// Data detail status peserta. Cakupan sama dengan dashboard: peserta pada periode login yang aktif.
// Definisi status mengikuti dashboard-participant-status.ts agar angka pie chart dan daftar cocok.

export type LoginFilter = "semua" | "sudah" | "belum" | "ditangguhkan";
export type WorkFilter = "semua" | "mengerjakan" | "selesai" | "belum";

export type LoginStatusRow = {
  identityId: string;
  periodId: string;
  revision: string;
  studentName: string;
  participantNumber: string;
  username: string;
  className: string | null;
  loggedIn: boolean;
  loginEnabled: boolean;
  suspensionReason: string | null;
  lastLoginLabel: string | null;
};

export type WorkStatusRow = {
  identityId: string;
  periodId: string;
  revision: string;
  studentName: string;
  participantNumber: string;
  className: string | null;
  workingTests: string[];
  doneCount: number;
  status: Exclude<WorkFilter, "semua">;
};

export type LoginStatusPage = {
  rows: LoginStatusRow[];
  counts: Record<LoginFilter, number>;
  defaultTimeZone: string;
};

export type WorkStatusPage = {
  rows: WorkStatusRow[];
  counts: Record<WorkFilter, number>;
  defaultTimeZone: string;
};

async function withReadClient<T>(run: (client: PoolClient, ianaZone: string, timeZone: string) => Promise<T>): Promise<T> {
  const client = await getPostgresPool().connect();
  try {
    await client.query("BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ");
    const timeZone = await loadDefaultTimeZoneWithClient(client);
    const result = await run(client, APP_TIME_ZONE_IANA[timeZone], timeZone);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function loadLoginStatusPage(filter: LoginFilter): Promise<LoginStatusPage> {
  return withReadClient(async (client, ianaZone, timeZone) => {
    const result = await client.query<Omit<LoginStatusRow, "loggedIn" | "loginEnabled"> & { lastLoginLocal: string | null; loginEnabled: boolean }>(
      `SELECT
         i.id::text AS "identityId",
         i.period_id::text AS "periodId",
         i.xmin::text AS revision,
         s.name AS "studentName",
         i.participant_number AS "participantNumber",
         i.username,
         p.class_name_snapshot AS "className",
         i.login_enabled AS "loginEnabled",
         i.suspension_reason AS "suspensionReason",
         to_char(i.last_login_at AT TIME ZONE $1, 'DD/MM/YYYY HH24:MI') AS "lastLoginLocal"
       FROM participant_identities i
       JOIN exam_periods e ON e.id = i.period_id AND e.is_active = true
       JOIN school_students s ON s.id = i.student_id
       LEFT JOIN student_class_placements p ON p.student_id = s.id AND p.period_id = i.period_id AND p.ended_at IS NULL
       ORDER BY p.class_name_snapshot NULLS LAST, s.name, i.participant_number`,
      [ianaZone],
    );
    const all: LoginStatusRow[] = result.rows.map((row) => ({
      identityId: row.identityId,
      periodId: row.periodId,
      revision: row.revision,
      studentName: row.studentName,
      participantNumber: row.participantNumber,
      username: row.username,
      className: row.className,
      loggedIn: row.lastLoginLocal !== null,
      loginEnabled: row.loginEnabled,
      suspensionReason: row.suspensionReason,
      lastLoginLabel: row.lastLoginLocal,
    }));
    const counts: Record<LoginFilter, number> = {
      semua: all.length,
      sudah: all.filter((row) => row.loggedIn).length,
      belum: all.filter((row) => !row.loggedIn).length,
      ditangguhkan: all.filter((row) => row.suspensionReason !== null).length,
    };
    const rows = all.filter((row) => {
      if (filter === "sudah") return row.loggedIn;
      if (filter === "belum") return !row.loggedIn;
      if (filter === "ditangguhkan") return row.suspensionReason !== null;
      return true;
    });
    return { rows, counts, defaultTimeZone: timeZone };
  });
}

export async function loadWorkStatusPage(filter: WorkFilter): Promise<WorkStatusPage> {
  return withReadClient(async (client, _ianaZone, timeZone) => {
    const result = await client.query<{
      identityId: string;
      periodId: string;
      revision: string;
      studentName: string;
      participantNumber: string;
      className: string | null;
      workingTests: string[];
      working: number;
      done: number;
    }>(
      `SELECT
         i.id::text AS "identityId",
         i.period_id::text AS "periodId",
         i.xmin::text AS revision,
         s.name AS "studentName",
         i.participant_number AS "participantNumber",
         p.class_name_snapshot AS "className",
         COALESCE(w.tests, ARRAY[]::text[]) AS "workingTests",
         COALESCE(st.working, 0)::int AS working,
         COALESCE(st.done, 0)::int AS done
       FROM participant_identities i
       JOIN exam_periods e ON e.id = i.period_id AND e.is_active = true
       JOIN school_students s ON s.id = i.student_id
       LEFT JOIN student_class_placements p ON p.student_id = s.id AND p.period_id = i.period_id AND p.ended_at IS NULL
       LEFT JOIN LATERAL (
         SELECT
           count(*) FILTER (WHERE a.completed_at IS NULL AND a.deadline > clock_timestamp())::int AS working,
           count(*) FILTER (WHERE a.completed_at IS NOT NULL OR a.deadline <= clock_timestamp())::int AS done
         FROM exam_attempts a WHERE a.participant_identity_id = i.id
       ) st ON true
       LEFT JOIN LATERAL (
         SELECT array_agg(DISTINCT a.test_name_snapshot ORDER BY a.test_name_snapshot) AS tests
         FROM exam_attempts a
         WHERE a.participant_identity_id = i.id AND a.completed_at IS NULL AND a.deadline > clock_timestamp()
       ) w ON true
       ORDER BY p.class_name_snapshot NULLS LAST, s.name, i.participant_number`,
    );
    const all: WorkStatusRow[] = result.rows.map((row) => ({
      identityId: row.identityId,
      periodId: row.periodId,
      revision: row.revision,
      studentName: row.studentName,
      participantNumber: row.participantNumber,
      className: row.className,
      workingTests: row.workingTests,
      doneCount: row.done,
      status: row.working > 0 ? "mengerjakan" : row.done > 0 ? "selesai" : "belum",
    }));
    const counts: Record<WorkFilter, number> = {
      semua: all.length,
      mengerjakan: all.filter((row) => row.status === "mengerjakan").length,
      selesai: all.filter((row) => row.status === "selesai").length,
      belum: all.filter((row) => row.status === "belum").length,
    };
    const rows = filter === "semua" ? all : all.filter((row) => row.status === filter);
    return { rows, counts, defaultTimeZone: timeZone };
  });
}
