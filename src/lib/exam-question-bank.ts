import "server-only";
import type { PoolClient } from "pg";

import type { Question, QuestionLetter } from "@/lib/question-types";

// Query bersama untuk bank soal yang dipakai editor tes dan modal pelaksanaan.
// Bank penuh hanya dimuat saat editor dibuka, bukan pada setiap kunjungan halaman.
type QuestionBankRow = {
  id: string; revision: string; topicId: string; topicName: string; topicTags: string[]; prompt: string; promptRich: unknown | null; hasPromptImage: boolean; promptImageIndex: number | null;
  a: string; b: string; c: string; d: string; e: string;
  richA: unknown | null; richB: unknown | null; richC: unknown | null; richD: unknown | null; richE: unknown | null;
  hasA: boolean; hasB: boolean; hasC: boolean; hasD: boolean; hasE: boolean; correctOption: QuestionLetter;
};

export type ExamSubjectTopic = { topicId: string; name: string; tags: string[] };

type Queryable = Pick<PoolClient, "query">;

const QUESTION_BANK_SQL = `SELECT q.id::text AS id, q.xmin::text AS revision, q.topic_id::text AS "topicId", t.name AS "topicName",
         COALESCE(t.tags, ARRAY[]::text[]) AS "topicTags",
         q.prompt_text AS prompt, q.prompt_rich AS "promptRich", q.prompt_image IS NOT NULL AS "hasPromptImage", q.prompt_image_index AS "promptImageIndex",
         q.option_a_text AS a, q.option_b_text AS b, q.option_c_text AS c, q.option_d_text AS d, q.option_e_text AS e,
         q.option_a_rich AS "richA", q.option_b_rich AS "richB", q.option_c_rich AS "richC", q.option_d_rich AS "richD", q.option_e_rich AS "richE",
         q.option_a_image IS NOT NULL AS "hasA", q.option_b_image IS NOT NULL AS "hasB", q.option_c_image IS NOT NULL AS "hasC",
         q.option_d_image IS NOT NULL AS "hasD", q.option_e_image IS NOT NULL AS "hasE", q.correct_option AS "correctOption"
       FROM question_bank q JOIN question_topics t ON t.id=q.topic_id ORDER BY q.id`;

// Hanya soal yang sudah dipakai tes; cukup untuk ringkasan mapel di daftar.
const REFERENCED_TOPIC_SQL = `SELECT q.id::text AS id, q.topic_id::text AS "topicId", t.name, COALESCE(t.tags, ARRAY[]::text[]) AS tags
       FROM question_bank q JOIN question_topics t ON t.id=q.topic_id
       WHERE q.id IN (SELECT question_id FROM exam_test_questions)`;

export async function loadExamQuestionBank(db: Queryable): Promise<Question[]> {
  const rows = (await db.query<QuestionBankRow>(QUESTION_BANK_SQL)).rows;
  return rows.map((row) => ({
    id: row.id, revision: row.revision, topicId: row.topicId, topicName: row.topicName, topicTags: row.topicTags ?? [], prompt: row.prompt, promptRich: row.promptRich,
    hasPromptImage: row.hasPromptImage, promptImageIndex: row.promptImageIndex, correctOption: row.correctOption,
    options: [
      { letter: "A", text: row.a, rich: row.richA, hasImage: row.hasA }, { letter: "B", text: row.b, rich: row.richB, hasImage: row.hasB },
      { letter: "C", text: row.c, rich: row.richC, hasImage: row.hasC }, { letter: "D", text: row.d, rich: row.richD, hasImage: row.hasD },
      { letter: "E", text: row.e, rich: row.richE, hasImage: row.hasE },
    ],
  }));
}

export async function loadReferencedQuestionTopics(db: Queryable): Promise<Map<string, ExamSubjectTopic>> {
  const rows = (await db.query<{ id: string; topicId: string; name: string; tags: string[] }>(REFERENCED_TOPIC_SQL)).rows;
  return new Map(rows.map((row) => [row.id, { topicId: row.topicId, name: row.name, tags: row.tags ?? [] }]));
}
