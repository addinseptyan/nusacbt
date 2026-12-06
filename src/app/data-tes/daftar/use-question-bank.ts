"use client";

import { useCallback, useEffect, useState } from "react";

import { loadQuestionBankForExam } from "@/app/data-tes/daftar/bank-actions";
import type { Question } from "@/lib/question-types";

export type QuestionBankStatus = "idle" | "loading" | "ready" | "error";
type BankState = { status: QuestionBankStatus; questions: Question[]; error: string | null };

const BANK_ERROR_MESSAGE = "Bank soal belum dapat dimuat. Periksa koneksi lalu coba lagi.";

// Bank soal hanya diambil saat editor membutuhkannya (enabled = true), sehingga
// kunjungan halaman Daftar Tes dan Pelaksanaan tidak lagi memuat seluruh bank.
export function useQuestionBank(enabled: boolean) {
  const [state, setState] = useState<BankState>({ status: "idle", questions: [], error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    loadQuestionBankForExam().then(
      (result) => {
        if (!active) return;
        setState(result.ok
          ? { status: "ready", questions: result.questions, error: null }
          : { status: "error", questions: [], error: result.error });
      },
      () => {
        if (active) setState({ status: "error", questions: [], error: BANK_ERROR_MESSAGE });
      },
    );
    return () => { active = false; };
  }, [enabled, attempt]);

  const retry = useCallback(() => {
    setState({ status: "idle", questions: [], error: null });
    setAttempt((value) => value + 1);
  }, []);

  // Saat diaktifkan tetapi belum ada hasil, tampilkan sebagai "loading".
  const status: QuestionBankStatus = enabled && state.status === "idle" ? "loading" : state.status;
  return { status, questions: state.questions, error: state.error, retry };
}
