import "server-only";

import { loadFinalGradeData, type FinalGradeData } from "@/app/data-tes/nilai-akhir/final-grade-data";
import { lockActiveAdminSession } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { getPostgresPool } from "@/lib/postgres";

export class FinalGradeSessionExpired extends Error {}
export class FinalGradePermissionDenied extends Error {}

export type FinalGradeTestPage = { test: { id: string; name: string; period: string }; data: FinalGradeData };

/**
 * Identitas tes dan daftar peserta dalam satu transaksi REPEATABLE READ.
 * Sesi admin diperiksa sebelum dan sesudah pembacaan: data tidak dikirim jika sesi habis saat menunggu kunci.
 * Mengembalikan null bila tes tidak ditemukan.
 */
export async function loadFinalGradeTestPage(testId: string, page: number): Promise<FinalGradeTestPage | null> {
  const client = await getPostgresPool().connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    const admin = await lockActiveAdminSession(client);
    if (!admin) throw new FinalGradeSessionExpired();
    if (!adminHasPermission(admin, "grading_overrides.manage")) throw new FinalGradePermissionDenied();
    const test = (await client.query<{ id: string; name: string; period: string }>(
      `SELECT t.id::text AS id,t.name,p.name AS period FROM exam_tests t JOIN exam_periods p ON p.id=t.period_id WHERE t.id=$1::bigint`,
      [testId],
    )).rows[0];
    if (!test) { await client.query("ROLLBACK"); return null; }
    const data = await loadFinalGradeData(client, testId, page);
    const active = await lockActiveAdminSession(client);
    if (!active || active.id !== admin.id) throw new FinalGradeSessionExpired();
    if (!adminHasPermission(active, "grading_overrides.manage")) throw new FinalGradePermissionDenied();
    await client.query("COMMIT");
    return { test, data };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
