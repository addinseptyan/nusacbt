"use server";

import type { PoolClient } from "pg";
import { redirect } from "next/navigation";

import { lockActiveAdminSession, PERMISSION_DENIED_MESSAGE, requireAdminAccess } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { loadExamQuestionBank } from "@/lib/exam-question-bank";
import { getPostgresPool } from "@/lib/postgres";
import type { Question } from "@/lib/question-types";

export type QuestionBankResult = { ok: true; questions: Question[] } | { ok: false; error: string };

// Dipanggil saat editor tes atau modal pelaksanaan dibuka. Bank penuh tidak ikut
// dimuat pada halaman, sehingga kunjungan Daftar Tes dan Pelaksanaan lebih ringan.
// Pola sesi sama dengan halaman (transaksi tidak READ ONLY karena sesi dikunci
// dengan SELECT ... FOR): sesi dikunci sebelum dan sesudah pembacaan, dan
// data tidak dikirim bila sesi berakhir di tengah jalan.
export async function loadQuestionBankForExam(): Promise<QuestionBankResult> {
  const { allowed } = await requireAdminAccess("exams.manage");
  if (!allowed) return { ok: false, error: PERMISSION_DENIED_MESSAGE };

  let questions: Question[];
  let client: PoolClient | undefined;
  try {
    client = await getPostgresPool().connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    const admin = await lockActiveAdminSession(client);
    if (!admin) throw new SessionExpired();
    if (!adminHasPermission(admin, "exams.manage")) {
      await client.query("ROLLBACK");
      return { ok: false, error: PERMISSION_DENIED_MESSAGE };
    }
    questions = await loadExamQuestionBank(client);
    const active = await lockActiveAdminSession(client);
    if (!active || active.id !== admin.id) throw new SessionExpired();
    await client.query("COMMIT");
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    if (error instanceof SessionExpired) redirect("/login");
    return { ok: false, error: "Bank soal belum dapat dimuat. Periksa koneksi lalu coba lagi." };
  } finally {
    client?.release();
  }
  return { ok: true, questions };
}

class SessionExpired extends Error {}
