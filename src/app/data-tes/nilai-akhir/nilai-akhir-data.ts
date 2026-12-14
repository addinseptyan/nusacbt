import "server-only";

import { classifyFinalGradeTest, type FinalGradeTestStatus } from "@/lib/final-grade-overview.mjs";
import { getPostgresPool } from "@/lib/postgres";

export type OverviewTest = {
  id: string;
  name: string;
  periodName: string;
  method: "highest" | "average";
  /** Revisi metode tes saat daftar dimuat; dipakai untuk memeriksa perubahan yang sudah berjalan. */
  methodRevision: string;
  participants: number;
  finalized: number;
  pending: number;
  unfinished: number;
  multi: number;
  /** Nama peserta yang punya lebih dari satu nilai dan belum ditetapkan (untuk peringatan). */
  multiNames: string[];
  status: FinalGradeTestStatus;
  label: string;
  detail: string;
  eligible: boolean;
};

type OverviewRow = {
  testId: string;
  testName: string;
  periodName: string;
  method: "highest" | "average";
  methodRevision: string;
  people: { name: string; finished: number; unfinished: number; finalized: boolean }[];
};

/** Ringkasan semua tes untuk halaman Nilai Akhir. Satu query, satu baris per tes. */
export async function loadFinalGradeOverview(): Promise<OverviewTest[]> {
  const result = await getPostgresPool().query<OverviewRow>(
    `WITH people AS (
       SELECT a.exam_test_id,a.participant_identity_id,MIN(s.name) AS name,
         count(*) FILTER (WHERE a.completed_at IS NOT NULL)::int AS finished,
         count(*) FILTER (WHERE a.completed_at IS NULL)::int AS unfinished,
         (f.finalized_at IS NOT NULL) AS finalized
       FROM exam_attempts a
       JOIN school_students s ON s.id=a.student_id
       LEFT JOIN exam_final_grade_state f ON f.exam_test_id=a.exam_test_id AND f.participant_identity_id=a.participant_identity_id
       GROUP BY a.exam_test_id,a.participant_identity_id,(f.finalized_at IS NOT NULL)
     )
     SELECT t.id::text AS "testId",t.name AS "testName",p.name AS "periodName",
       COALESCE(s.method,'highest') AS method,COALESCE(s.revision,0)::text AS "methodRevision",
       COALESCE(json_agg(json_build_object('name',pe.name,'finished',pe.finished,'unfinished',pe.unfinished,'finalized',pe.finalized))
         FILTER (WHERE pe.participant_identity_id IS NOT NULL),'[]'::json) AS people
     FROM exam_tests t
     JOIN exam_periods p ON p.id=t.period_id
     LEFT JOIN exam_final_grade_settings s ON s.exam_test_id=t.id
     LEFT JOIN people pe ON pe.exam_test_id=t.id
     GROUP BY t.id,t.name,p.name,p.is_active,p.start_date,t.starts_at,s.method,s.revision
     ORDER BY p.is_active DESC,p.start_date DESC,t.starts_at DESC,lower(t.name),t.id`,
  );
  return result.rows.map((row) => {
    const c = classifyFinalGradeTest(row.people);
    return {
      id: row.testId,
      name: row.testName,
      periodName: row.periodName,
      method: row.method,
      methodRevision: row.methodRevision,
      participants: c.participants,
      finalized: c.finalized,
      pending: c.pending,
      unfinished: c.unfinished,
      multi: c.multi,
      multiNames: row.people.filter((p) => !p.finalized && p.unfinished === 0 && p.finished > 1).map((p) => `${p.name} (${p.finished} nilai)`),
      status: c.status,
      label: c.label,
      detail: c.detail,
      eligible: c.eligible,
    };
  });
}
