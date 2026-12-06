"use client";

import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { QuestionBankStatus } from "@/app/data-tes/daftar/use-question-bank";

// Status pengganti daftar soal saat bank masih dimuat atau gagal dimuat.
export function QuestionBankNotice({ status, error, onRetry }: { status: QuestionBankStatus; error: string | null; onRetry: () => void }) {
  if (status === "error") {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">
        <span>{error}</span>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>Coba lagi</Button>
      </div>
    );
  }
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
      <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
      <span>Memuat bank soal…</span>
    </div>
  );
}
