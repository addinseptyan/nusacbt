import { FOLLOW_UP_MAX_ROWS } from "./followup-report.mjs";

// Baris (tes, siswa) dalam satu periode. Peserta diambil dari pelaksanaan yang sudah dirilis
// (reguler, susulan, atau remidi). Pengerjaan selesai dan nilai akhir dibaca dari tabel asli.
// Tidak ada data jawaban, soal, token, atau sandi yang dibaca di sini.
const ROWS_SQL = `
WITH base AS (
  SELECT DISTINCT ON (r.exam_test_id, sp.student_id)
    r.exam_test_id, sp.student_id, sp.placement_id
  FROM exam_schedule_participants sp
  JOIN exam_schedule_runs r ON r.id = sp.run_id
  WHERE r.period_id = $1::bigint AND r.published_at IS NOT NULL
  ORDER BY r.exam_test_id, sp.student_id, r.starts_at, r.id
),
evidence AS (
  SELECT a.exam_test_id, a.student_id,
    bool_or(a.kind = 'regular') AS finished_regular,
    bool_or(a.kind IN ('makeup', 'remedial')) AS has_follow_up,
    jsonb_agg(jsonb_build_object('correctCount', a.correct_count, 'questionCount', a.question_count) ORDER BY a.id) AS attempts
  FROM exam_attempts a
  WHERE a.period_id = $1::bigint AND a.completed_at IS NOT NULL
  GROUP BY a.exam_test_id, a.student_id
),
finals AS (
  SELECT s.exam_test_id, pi.student_id, (s.finalized_at IS NOT NULL) AS finalized
  FROM exam_final_grade_state s
  JOIN participant_identities pi ON pi.id = s.participant_identity_id AND pi.period_id = s.period_id
  WHERE s.period_id = $1::bigint
)
SELECT b.exam_test_id::text AS "testId", t.name AS "testName", b.student_id::text AS "studentId",
  st.name, st.nisn, pl.class_name_snapshot AS "className", COALESCE(gs.method, 'highest') AS method,
  COALESCE(e.finished_regular, false) AS "finishedRegular", COALESCE(e.has_follow_up, false) AS "hasFollowUp",
  COALESCE(f.finalized, false) AS finalized, COALESCE(e.attempts, '[]'::jsonb) AS attempts
FROM base b
JOIN exam_tests t ON t.id = b.exam_test_id
JOIN school_students st ON st.id = b.student_id
JOIN student_class_placements pl ON pl.id = b.placement_id
LEFT JOIN exam_final_grade_settings gs ON gs.exam_test_id = b.exam_test_id
LEFT JOIN evidence e ON e.exam_test_id = b.exam_test_id AND e.student_id = b.student_id
LEFT JOIN finals f ON f.exam_test_id = b.exam_test_id AND f.student_id = b.student_id
ORDER BY t.name, st.name, b.exam_test_id, b.student_id
LIMIT $2::int`;

export async function loadPeriods(client) {
  return (await client.query(
    `SELECT id::text AS id, name, is_active AS "isActive" FROM exam_periods ORDER BY start_date DESC, id DESC`,
  )).rows;
}

export async function loadPeriodTests(client, periodId) {
  return (await client.query(
    `SELECT id::text AS id, name, COALESCE((SELECT method FROM exam_final_grade_settings s WHERE s.exam_test_id = t.id), 'highest') AS method
     FROM exam_tests t WHERE t.period_id = $1::bigint ORDER BY name, id`,
    [periodId],
  )).rows;
}

/**
 * @returns {Promise<{rows: object[], tooMany: boolean}>} tooMany jika peserta melebihi batas.
 */
export async function loadFollowUpRows(client, periodId) {
  const result = await client.query(ROWS_SQL, [periodId, FOLLOW_UP_MAX_ROWS + 1]);
  const tooMany = result.rows.length > FOLLOW_UP_MAX_ROWS;
  return { rows: tooMany ? [] : result.rows, tooMany };
}
