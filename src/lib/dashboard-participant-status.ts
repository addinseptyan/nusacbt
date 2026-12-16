import type { PoolClient } from "pg";

export type ParticipantStatusStats = {
  periodNames: string[];
  total: number;
  loggedIn: number;
  notLoggedIn: number;
  notStarted: number;
  inProgress: number;
  finished: number;
};

// Cakupan: peserta pada periode login yang sedang aktif.
// - Sudah login: pernah berhasil masuk (last_login_at terisi).
// - Sedang: punya percobaan yang belum selesai dan belum melewati batas waktu.
// - Selesai: punya percobaan selesai (atau sudah lewat batas waktu) dan tidak sedang mengerjakan apa pun.
// - Belum: belum punya percobaan sama sekali.
export async function loadParticipantStatusStats(client: PoolClient): Promise<ParticipantStatusStats> {
  const periods = await client.query<{ name: string }>(
    "SELECT name FROM exam_periods WHERE is_active = true ORDER BY start_date DESC, id DESC",
  );
  const rows = await client.query<{ total: number; loggedIn: number; inProgress: number; finished: number }>(
    `SELECT
       count(*)::int AS total,
       count(*) FILTER (WHERE i.last_login_at IS NOT NULL)::int AS "loggedIn",
       count(*) FILTER (WHERE st.working > 0)::int AS "inProgress",
       count(*) FILTER (WHERE st.working = 0 AND st.done > 0)::int AS finished
     FROM participant_identities i
     JOIN exam_periods p ON p.id = i.period_id AND p.is_active = true
     LEFT JOIN LATERAL (
       SELECT
         count(*) FILTER (WHERE a.completed_at IS NULL AND a.deadline > clock_timestamp())::int AS working,
         count(*) FILTER (WHERE a.completed_at IS NOT NULL OR a.deadline <= clock_timestamp())::int AS done
       FROM exam_attempts a WHERE a.participant_identity_id = i.id
     ) st ON true`,
  );
  const row = rows.rows[0] ?? { total: 0, loggedIn: 0, inProgress: 0, finished: 0 };
  return {
    periodNames: periods.rows.map((item) => item.name),
    total: row.total,
    loggedIn: row.loggedIn,
    notLoggedIn: row.total - row.loggedIn,
    notStarted: row.total - row.inProgress - row.finished,
    inProgress: row.inProgress,
    finished: row.finished,
  };
}
