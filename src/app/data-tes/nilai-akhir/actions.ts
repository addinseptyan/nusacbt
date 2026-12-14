"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";

import { changeFinalGrade } from "@/app/data-tes/nilai-akhir/final-grade-actions";
import { getAdminSession, PERMISSION_DENIED_MESSAGE } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { validDataId } from "@/lib/class-validation.mjs";
import { examAnswerRevision } from "@/lib/exam-attempt-validation.mjs";
import { finalGradeEvidenceDigest, type FinalEvidence } from "@/lib/exam-final-grade-server";
import { classifyFinalGradeTest, describeFinalGradeStatus } from "@/lib/final-grade-overview.mjs";
import { getPostgresPool } from "@/lib/postgres";

const MAX_TESTS = 100;

export type BulkTestResult = {
  testId: string;
  testName: string;
  outcome: "ditetapkan" | "dilewati";
  applied: number;
  failures: string[];
  detail: string;
};
export type BulkFinalizeResult = { ok: true; tests: BulkTestResult[] } | { ok: false; error: string };

type Person = { identityId: string; finished: number; unfinished: number; finalized: boolean; stateRevision: string; evidence: FinalEvidence[] };
type AttemptRow = {
  identityId: string; id: string; kind: FinalEvidence["kind"]; correctCount: number | null; questionCount: number;
  completed: boolean; finalized: boolean; stateRevision: string;
};

async function loadTest(testId: string) {
  const pool = getPostgresPool();
  const test = (await pool.query<{ testName: string; settingsRevision: string }>(
    `SELECT t.name AS "testName",COALESCE(s.revision,0)::text AS "settingsRevision"
     FROM exam_tests t LEFT JOIN exam_final_grade_settings s ON s.exam_test_id=t.id WHERE t.id=$1::bigint`,
    [testId],
  )).rows[0];
  if (!test) return null;
  const attempts = (await pool.query<AttemptRow>(
    `SELECT a.participant_identity_id::text AS "identityId",a.id::text AS id,a.kind,a.correct_count::int AS "correctCount",
       a.question_count::int AS "questionCount",a.completed_at IS NOT NULL AS completed,
       (f.finalized_at IS NOT NULL) AS finalized,COALESCE(f.revision,0)::text AS "stateRevision"
     FROM exam_attempts a
     LEFT JOIN exam_final_grade_state f ON f.exam_test_id=a.exam_test_id AND f.participant_identity_id=a.participant_identity_id
     WHERE a.exam_test_id=$1::bigint ORDER BY a.participant_identity_id,a.id`,
    [testId],
  )).rows;
  const byPerson = new Map<string, Person>();
  for (const row of attempts) {
    const person = byPerson.get(row.identityId) ?? { identityId: row.identityId, finished: 0, unfinished: 0, finalized: row.finalized, stateRevision: row.stateRevision, evidence: [] };
    if (row.completed) {
      person.finished += 1;
      // Sama dengan changeFinalGrade: hanya pengerjaan selesai yang punya jumlah benar yang masuk bukti.
      if (row.correctCount !== null) person.evidence.push({ id: row.id, kind: row.kind, correctCount: row.correctCount, questionCount: row.questionCount });
    } else {
      person.unfinished += 1;
    }
    byPerson.set(row.identityId, person);
  }
  return { testName: test.testName, settingsRevision: test.settingsRevision, people: Array.from(byPerson.values()) };
}

export type BulkMethodResult = {
  testId: string;
  testName: string;
  outcome: "diubah" | "dilewati" | "gagal";
  detail: string;
};
export type BulkMethodChangeResult = { ok: true; tests: BulkMethodResult[] } | { ok: false; error: string };

/**
 * Mengubah metode penilaian beberapa tes sekaligus. Form berisi `testId` dan `expectedRevision`
 * berurutan (indeks sama). Tes yang sudah punya nilai ditetapkan dilewati di server, bukan hanya di
 * tampilan. Setiap tes lain memakai changeFinalGrade, sehingga revisi metode per tes tetap diperiksa.
 */
export async function changeMethodsInBulk(form: FormData): Promise<BulkMethodChangeResult> {
  const session = await getAdminSession();
  if (!session || !adminHasPermission(session, "grading_overrides.manage")) return { ok: false, error: PERMISSION_DENIED_MESSAGE };
  if (!(form instanceof FormData)) return { ok: false, error: "Data tidak valid. Muat ulang." };
  const target = form.get("targetMethod");
  const testIds = form.getAll("testId");
  const revisions = form.getAll("expectedRevision");
  if ((target !== "highest" && target !== "average") || !testIds.length || testIds.length !== revisions.length || testIds.length > MAX_TESTS) {
    return { ok: false, error: "Pilihan tes tidak valid. Muat ulang." };
  }
  const pairs = testIds.map((value, index) => ({ testId: validDataId(typeof value === "string" ? value : null), revision: examAnswerRevision(revisions[index]) }));
  if (pairs.some((pair) => pair.testId === null || pair.revision === null)) return { ok: false, error: "Pilihan tes tidak valid. Muat ulang." };

  const pool = getPostgresPool();
  const tests: BulkMethodResult[] = [];
  for (const { testId, revision } of pairs as { testId: string; revision: string }[]) {
    const row = (await pool.query<{ testName: string; method: "highest" | "average"; settingsRevision: string; finalized: number }>(
      `SELECT t.name AS "testName",COALESCE(s.method,'highest') AS method,COALESCE(s.revision,0)::text AS "settingsRevision",
         (SELECT count(*)::int FROM exam_final_grade_state f WHERE f.exam_test_id=t.id AND f.finalized_at IS NOT NULL) AS finalized
       FROM exam_tests t LEFT JOIN exam_final_grade_settings s ON s.exam_test_id=t.id WHERE t.id=$1::bigint`,
      [testId],
    )).rows[0];
    if (!row) {
      tests.push({ testId, testName: "Tes tidak ditemukan", outcome: "dilewati", detail: "Tes sudah tidak ada. Muat ulang daftar." });
      continue;
    }
    if (row.finalized > 0) {
      tests.push({ testId, testName: row.testName, outcome: "dilewati", detail: `${row.finalized} peserta sudah ditetapkan. Ubah metodenya di detail tes.` });
      continue;
    }
    if (row.method === target) {
      tests.push({ testId, testName: row.testName, outcome: "dilewati", detail: "Sudah memakai metode ini." });
      continue;
    }
    const fd = new FormData();
    fd.set("operationId", randomUUID());
    fd.set("testId", testId);
    fd.set("identityId", "");
    fd.set("operation", "method");
    fd.set("expectedRevision", revision);
    fd.set("expectedMethodRevision", revision);
    fd.set("expectedDigest", "");
    fd.set("targetMethod", target);
    const result = await changeFinalGrade(fd);
    tests.push(result.ok
      ? { testId, testName: row.testName, outcome: "diubah", detail: `Metode diubah ke ${target === "highest" ? "Tertinggi" : "Rata-rata"}` }
      : { testId, testName: row.testName, outcome: "gagal", detail: result.error });
  }
  revalidatePath("/data-tes/nilai-akhir", "layout");
  revalidatePath("/data-tes/monitoring");
  return { ok: true, tests };
}

/**
 * Menetapkan nilai akhir semua peserta yang siap pada tes terpilih. Setiap peserta memakai
 * changeFinalGrade, sehingga pemeriksaan revisi, digest, dan pencabutan izin ulang tetap berlaku.
 * Tes yang tidak siap (perlu ditinjau, masih ada pengerjaan belum selesai, atau sudah ditetapkan) dilewati.
 */
export async function finalizeGradesInBulk(form: FormData): Promise<BulkFinalizeResult> {
  const session = await getAdminSession();
  if (!session || !adminHasPermission(session, "grading_overrides.manage")) return { ok: false, error: PERMISSION_DENIED_MESSAGE };
  if (!(form instanceof FormData)) return { ok: false, error: "Data tidak valid. Muat ulang." };
  const raw = form.getAll("testId");
  const ids = Array.from(new Set(raw.map((value) => (typeof value === "string" ? validDataId(value) : null))));
  if (!ids.length || ids.length > MAX_TESTS || ids.some((id) => id === null)) return { ok: false, error: "Pilihan tes tidak valid. Muat ulang." };

  const tests: BulkTestResult[] = [];
  for (const testId of ids as string[]) {
    const test = await loadTest(testId);
    if (!test) {
      tests.push({ testId, testName: "Tes tidak ditemukan", outcome: "dilewati", applied: 0, failures: [], detail: "Tes sudah tidak ada. Muat ulang daftar." });
      continue;
    }
    const classification = classifyFinalGradeTest(test.people.map((p) => ({ finished: p.finished, unfinished: p.unfinished, finalized: p.finalized })));
    if (!classification.eligible) {
      tests.push({ testId, testName: test.testName, outcome: "dilewati", applied: 0, failures: [], detail: describeFinalGradeStatus(classification.status, classification) });
      continue;
    }
    const failures: string[] = [];
    let applied = 0;
    for (const person of test.people.filter((p) => !p.finalized)) {
      const fd = new FormData();
      fd.set("operationId", randomUUID());
      fd.set("testId", testId);
      fd.set("identityId", person.identityId);
      fd.set("operation", "finalize");
      fd.set("expectedRevision", person.stateRevision);
      fd.set("expectedMethodRevision", test.settingsRevision);
      fd.set("expectedDigest", finalGradeEvidenceDigest(person.evidence));
      fd.set("targetMethod", "");
      const result = await changeFinalGrade(fd);
      if (result.ok) applied += 1;
      else failures.push(result.error);
    }
    tests.push({
      testId, testName: test.testName, outcome: "ditetapkan", applied, failures,
      detail: failures.length ? `${applied} peserta ditetapkan, ${failures.length} dilewati` : `${applied} peserta ditetapkan`,
    });
  }
  revalidatePath("/data-tes/nilai-akhir", "layout");
  revalidatePath("/data-tes/monitoring");
  return { ok: true, tests };
}
