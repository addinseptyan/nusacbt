import type { Pool } from "pg";

export const EXPORT_LIST_PAGE_SIZE = 25;
export const EXPORT_BATCH_SIZE = 100;

// Filter bank soal untuk ekspor. Dipakai halaman dan aksi pemilihan batch agar
// urutan dan isi daftar selalu sama.
export function buildExportFilter(topicId: string, search: string): { whereSql: string; values: string[] } {
  const values: string[] = [];
  const where: string[] = [];
  if (topicId) {
    values.push(topicId);
    where.push(`q.topic_id = $${values.length}::bigint`);
  }
  if (search) {
    values.push(`%${search.replace(/[%_\\]/g, "\\$&")}%`);
    where.push(`(q.prompt_text ILIKE $${values.length} ESCAPE '\\' OR t.name ILIKE $${values.length} ESCAPE '\\' OR array_to_string(t.tags, ' ') ILIKE $${values.length} ESCAPE '\\')`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  return { whereSql, values };
}

export async function countExportQuestions(pool: Pick<Pool, "query">, topicId: string, search: string): Promise<number> {
  const { whereSql, values } = buildExportFilter(topicId, search);
  const result = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM question_bank q JOIN question_topics t ON t.id = q.topic_id ${whereSql}`,
    values,
  );
  return result.rows[0]?.n ?? 0;
}

// Urutan daftar ekspor: terbaru diubah lebih dulu, lalu id terbesar.
export const EXPORT_ORDER_SQL = "ORDER BY q.updated_at DESC, q.id DESC";
