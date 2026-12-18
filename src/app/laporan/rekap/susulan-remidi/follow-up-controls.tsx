"use client";

import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const KKM_STORAGE_KEY = "nusacbt.susulanRemidi.kkm";

const KKM_DEBOUNCE_MS = 600;
const KKM_PATTERN = /^\d{1,3}(\.\d{1,2})?$/;

/** Sejalan dengan parseKkm di lib/followup-report.mjs: kosong, atau angka 0–100 dengan paling banyak dua desimal. */
export function kkmDraftValid(text: string) {
  const normalized = text.trim().replace(",", ".");
  if (normalized === "") return true;
  return KKM_PATTERN.test(normalized) && Number(normalized) <= 100;
}

export type FollowUpPeriodOption = { id: string; name: string; isActive: boolean };

/**
 * Periode dan KKM tanpa tombol "Tampilkan". Periode berlaku saat dipilih; KKM berlaku setelah berhenti mengetik,
 * saat Enter, atau saat keluar dari kolom. Navigasi memakai scroll: false agar posisi halaman tetap.
 */
export function FollowUpControls({ periods, periodId, kkmInput }: {
  periods: FollowUpPeriodOption[];
  periodId: string | null;
  kkmInput: string;
}) {
  const router = useRouter();
  const [period, setPeriod] = useState(periodId ?? "");
  const [draft, setDraft] = useState(kkmInput);
  const [applied, setApplied] = useState(kkmInput);
  const [pending, startTransition] = useTransition();
  // Nilai KKM dari props yang sudah diproses. Dipakai untuk menyinkronkan kolom saat URL berubah dari luar.
  const [syncedKkm, setSyncedKkm] = useState(kkmInput);
  if (kkmInput !== syncedKkm) {
    setSyncedKkm(kkmInput);
    // Hanya menimpa kolom bila tidak ada edit yang belum terkirim, agar ketikan pengguna tidak hilang.
    if (draft === applied) {
      setDraft(kkmInput);
      setApplied(kkmInput);
    }
  }

  const navigate = useCallback((nextPeriod: string, nextKkm: string) => {
    const params = new URLSearchParams();
    if (nextPeriod) params.set("periode", nextPeriod);
    params.set("kkm", nextKkm);
    if (kkmDraftValid(nextKkm) && nextKkm.trim() !== "") {
      try {
        window.localStorage.setItem(KKM_STORAGE_KEY, nextKkm.trim());
      } catch {
        // Penyimpanan lokal tidak tersedia; KKM tetap berlaku untuk tampilan ini.
      }
    }
    startTransition(() => {
      router.replace(`/laporan/rekap/susulan-remidi?${params.toString()}`, { scroll: false });
    });
  }, [router]);

  // Pulihkan KKM terakhir saat halaman dibuka tanpa parameter kkm (mis. setelah pindah menu).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("kkm")) return;
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(KKM_STORAGE_KEY);
    } catch {
      stored = null;
    }
    if (!stored || !kkmDraftValid(stored) || stored.trim() === kkmInput.trim()) return;
    navigate(period, stored);
    // Hanya saat mount: pemulihan tidak boleh menimpa edit pengguna berikutnya.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!kkmDraftValid(draft) || draft.trim() === applied.trim()) return;
    const timer = window.setTimeout(() => {
      setApplied(draft);
      navigate(period, draft);
    }, KKM_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, applied, period, navigate]);

  function commitKkm() {
    if (!kkmDraftValid(draft) || draft.trim() === applied.trim()) return;
    setApplied(draft);
    navigate(period, draft);
  }

  function status(): ReactNode {
    if (!kkmDraftValid(draft)) return <span className="text-red-600 dark:text-red-400">Angka tidak valid</span>;
    if (draft.trim() !== applied.trim() || pending) return <span className="text-muted-foreground">Menerapkan…</span>;
    if (applied.trim() === "") return <span className="text-muted-foreground">Belum diisi</span>;
    return (
      <span className="inline-flex items-center gap-1 text-accent-foreground">
        <Check className="size-3.5" aria-hidden="true" />KKM diterapkan
      </span>
    );
  }

  return (
    <div>
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr]">
        <div>
          <label htmlFor="follow-up-period" className="mb-1 block text-xs font-semibold">Periode</label>
          <Select value={period} onValueChange={(val) => { setPeriod(val); navigate(val, applied); }}>
            <SelectTrigger id="follow-up-period" className="data-[size=default]:h-9 w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {periods.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}{p.isActive ? " (aktif)" : ""}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label htmlFor="follow-up-kkm" className="mb-1 block text-xs font-semibold">KKM</label>
          <div className="relative">
            <Input
              id="follow-up-kkm"
              inputMode="decimal"
              placeholder="mis. 75"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitKkm}
              onKeyDown={(e) => { if (e.key === "Enter") commitKkm(); }}
              aria-describedby="follow-up-kkm-status"
              className="h-9 w-full min-w-0 pr-40 tabular-nums"
            />
            <span id="follow-up-kkm-status" aria-live="polite" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold">
              {status()}
            </span>
          </div>
        </div>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        KKM hanya dipakai untuk rekap ini dan disimpan di browser ini saja, tidak di server. KKM diterapkan otomatis setelah berhenti mengetik, saat Enter, atau saat keluar dari kolom.
      </p>
    </div>
  );
}
