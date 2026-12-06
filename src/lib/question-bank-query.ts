import type { Pool, PoolClient } from "pg";

import type { Question, QuestionLetter } from "@/lib/question-types";

export const QUESTION_PAGE_SIZE = 25;
// Batas pemilihan sekaligus; di atas ini penghapusan massal tetap ditolak oleh server.
export const QUESTION_REF_MAX = 5000;
const SEARCH_MAX_LENGTH = 200;

type Queryable = Pick<Pool, "query"> | Pick<PoolClient, "query">;

export type QuestionRow = {
  id: string; revision: string; topicId: string; topicName: string; topicTags: string[];
  prompt: string; promptRich: unknown | null; hasPromptImage: boolean; promptImageIndex: number | null;
  a: string; b: string; c: string; d: string; e: string;
  richA: unknown | null; richB: unknown | null; richC: unknown | null; richD: unknown | null; richE: unknown | null;
  hasA: boolean; hasB: boolean; hasC: boolean; hasD: boolean; hasE: boolean;
  correctOption: QuestionLetter;
};

// Pencarian harus sama dengan matchesMultiKeyword: setiap kata harus muncul di salah satu bagian
// (teks soal, nama mapel, tag, atau pilihan A–E). Kata tidak mengandung spasi, sehingga tidak
// pernah menyeberangi batas antarbagian.
export function parseQuestionSearch(raw: string): string[] {
  return raw.slice(0, SEARCH_MAX_LENGTH).trim().toLocaleLowerCase("id-ID").split(/\s+/).filter(Boolean);
}

const HAYSTACK = "concat_ws(' ', q.prompt_text, t.name, array_to_string(t.tags, ' '), q.option_a_text, q.option_b_text, q.option_c_text, q.option_d_text, q.option_e_text)";

function buildWhere(topicId: string | null, tokens: string[]) {
  const values: unknown[] = [];
  const parts: string[] = [];
  if (topicId) {
    values.push(topicId);
    parts.push(`q.topic_id = $${values.length}::bigint`);
  }
  for (const token of tokens) {
    values.push(token);
    // ICU collation: database berlokal C hanya mengubah huruf ASCII, sedangkan toLocaleLowerCase("id-ID") mengubah semua huruf.
    parts.push(`strpos(lower((${HAYSTACK}) COLLATE "und-x-icu"), $${values.length}) > 0`);
  }
  return { where: parts.length ? `WHERE ${parts.join(" AND ")}` : "", values };
}

export async function countQuestions(db: Queryable, topicId: string | null, tokens: string[]): Promise<number> {
  const { where, values } = buildWhere(topicId, tokens);
  const result = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM question_bank q JOIN question_topics t ON t.id = q.topic_id ${where}`,
    values,
  );
  return result.rows[0]?.n ?? 0;
}

export async function loadQuestionPage(
  db: Queryable,
  topicId: string | null,
  tokens: string[],
  page: number,
): Promise<QuestionRow[]> {
  const { where, values } = buildWhere(topicId, tokens);
  values.push(QUESTION_PAGE_SIZE, page * QUESTION_PAGE_SIZE);
  const result = await db.query<QuestionRow>(
    `SELECT q.id::text AS id, q.xmin::text AS revision, q.topic_id::text AS "topicId", t.name AS "topicName", t.tags AS "topicTags",
      q.prompt_text AS prompt, q.prompt_rich AS "promptRich", q.prompt_image IS NOT NULL AS "hasPromptImage", q.prompt_image_index AS "promptImageIndex",
      q.option_a_text AS a, q.option_b_text AS b, q.option_c_text AS c, q.option_d_text AS d, q.option_e_text AS e,
      q.option_a_rich AS "richA", q.option_b_rich AS "richB", q.option_c_rich AS "richC", q.option_d_rich AS "richD", q.option_e_rich AS "richE",
      q.option_a_image IS NOT NULL AS "hasA", q.option_b_image IS NOT NULL AS "hasB", q.option_c_image IS NOT NULL AS "hasC",
      q.option_d_image IS NOT NULL AS "hasD", q.option_e_image IS NOT NULL AS "hasE", q.correct_option AS "correctOption"
     FROM question_bank q JOIN question_topics t ON t.id = q.topic_id ${where}
     ORDER BY q.id ASC LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return result.rows;
}

export async function loadQuestionRefs(
  db: Queryable,
  topicId: string | null,
  tokens: string[],
): Promise<{ id: string; revision: string }[]> {
  const { where, values } = buildWhere(topicId, tokens);
  values.push(QUESTION_REF_MAX + 1);
  const result = await db.query<{ id: string; revision: string }>(
    `SELECT q.id::text AS id, q.xmin::text AS revision
     FROM question_bank q JOIN question_topics t ON t.id = q.topic_id ${where}
     ORDER BY q.id ASC LIMIT $${values.length}`,
    values,
  );
  return result.rows;
}

export function toQuestion(row: QuestionRow): Question {
  return {
    id: row.id, revision: row.revision, topicId: row.topicId, topicName: row.topicName, topicTags: row.topicTags ?? [],
    prompt: row.prompt, promptRich: row.promptRich, hasPromptImage: row.hasPromptImage, promptImageIndex: row.promptImageIndex, correctOption: row.correctOption,
    options: [
      { letter: "A", text: row.a, rich: row.richA, hasImage: row.hasA }, { letter: "B", text: row.b, rich: row.richB, hasImage: row.hasB },
      { letter: "C", text: row.c, rich: row.richC, hasImage: row.hasC }, { letter: "D", text: row.d, rich: row.richD, hasImage: row.hasD },
      { letter: "E", text: row.e, rich: row.richE, hasImage: row.hasE },
    ],
  };
}
