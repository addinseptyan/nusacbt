"use server";

import { PERMISSION_DENIED_MESSAGE, requireAdminAccess } from "@/lib/admin-auth";
import { getPostgresPool } from "@/lib/postgres";
import { buildExportFilter, EXPORT_BATCH_SIZE, EXPORT_ORDER_SQL } from "@/lib/question-export-query";

export type ExportIdsResult = { ok: true; ids: string[] } | { ok: false; error: string };

// Dipanggil saat tombol "Pilih N–M" ditekan: mengambil id dalam rentang urutan daftar ekspor
// dengan filter yang sama seperti halaman. Jumlah dibatasi satu batch.
export async function loadExportQuestionIds(topicId: string, search: string, offset: number, limit: number): Promise<ExportIdsResult> {
  const { allowed } = await requireAdminAccess("questions.export");
  if (!allowed) return { ok: false, error: PERMISSION_DENIED_MESSAGE };
  const topic = topicId ? topicId.trim() : "";
  if (topic && !/^[1-9]\d{0,18}$/.test(topic)) return { ok: false, error: "Topik tidak valid." };
  if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > EXPORT_BATCH_SIZE) {
    return { ok: false, error: "Rentang pilihan tidak valid." };
  }
  try {
    const { whereSql, values } = buildExportFilter(topic, search.trim().slice(0, 100));
    const result = await getPostgresPool().query<{ id: string }>(
      `SELECT q.id::text AS id
       FROM question_bank q
       JOIN question_topics t ON t.id = q.topic_id
       ${whereSql}
       ${EXPORT_ORDER_SQL}
       LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, limit, offset],
    );
    return { ok: true, ids: result.rows.map((row) => row.id) };
  } catch {
    return { ok: false, error: "Pilihan soal belum dapat dimuat. Coba lagi." };
  }
}
