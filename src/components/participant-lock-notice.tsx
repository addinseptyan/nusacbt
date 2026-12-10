"use client";

import { useEffect, useState } from "react";
import { LockKeyhole } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatCountdown } from "@/lib/participant-lock-format.mjs";

type Stored = { until: number; reason: string; context?: unknown };
// Kunci token dibagikan ke semua notifikasi di tab ini (kartu daftar tes dan banner).
export const TOKEN_LOCK_STORAGE_KEY = "nusacbt.peserta.token-lock";
const LOCK_EVENT = "nusacbt:lock-changed";

function readStored(key: string): Stored | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(key) ?? "null") as Stored | null;
    return parsed && Number.isFinite(parsed.until) && typeof parsed.reason === "string" ? parsed : null;
  } catch { return null; }
}

type LockOptions = {
  /** Konteks kunci (JSON) yang disimpan bersama batas waktu. */
  context?: unknown;
  /** Memeriksa ulang sisa kunci ke server saat notifikasi tersimpan dipulihkan; 0 berarti sudah dibuka, null berarti pakai data tersimpan. */
  verify?: (context: unknown) => Promise<number | null>;
};

/**
 * Hitung mundur kunci peserta. Sisa waktu dan alasan berasal dari server, lalu berkurang di klien.
 * Batas waktu disimpan di sessionStorage (dengan alasan dan konteks) agar notifikasi tetap tampil
 * setelah halaman dimuat ulang. Saat dipulihkan, sisa waktu diperiksa ulang ke server karena kunci
 * bisa sudah dibuka pengawas. version berubah setiap respons aksi.
 */
export function useLockCountdown(seconds: number | null | undefined, reason: string, storageKey: string, version?: unknown, options?: LockOptions) {
  const [state, setState] = useState<{ remaining: number; reason: string }>({ remaining: 0, reason: "" });
  const contextKey = JSON.stringify(options?.context ?? null);
  const verify = options?.verify;

  // Respons server baru menggantikan hitungan lama, termasuk kunci berikutnya dengan durasi sama.
  // Dependensi berupa nilai primitif agar render ulang tidak mereset hitungan.
  useEffect(() => {
    if (!seconds || seconds <= 0) return;
    const remaining = Math.ceil(seconds);
    // Sinkron dengan sisa kunci dari server (sumber eksternal), bukan turunan state lokal.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState({ remaining, reason });
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ until: Date.now() + remaining * 1000, reason, context: JSON.parse(contextKey) }));
      window.dispatchEvent(new CustomEvent(LOCK_EVENT, { detail: storageKey }));
    } catch { /* penyimpanan tidak tersedia */ }
  }, [seconds, reason, storageKey, version, contextKey]);

  // Muat ulang halaman, atau notifikasi lain di tab ini mengunci: pulihkan batas waktu tersimpan bila masih berjalan.
  useEffect(() => {
    const restore = () => {
      const stored = readStored(storageKey);
      if (!stored) return;
      const left = Math.ceil((stored.until - Date.now()) / 1000);
      if (left <= 0) {
        try { sessionStorage.removeItem(storageKey); } catch { /* abaikan */ }
        return;
      }
      if (!verify || stored.context == null) {
        setState({ remaining: left, reason: stored.reason });
        return;
      }
      verify(stored.context).then((serverLeft) => {
        if (serverLeft === null) {
          setState({ remaining: left, reason: stored.reason });
        } else if (serverLeft > 0) {
          try {
            sessionStorage.setItem(storageKey, JSON.stringify({ until: Date.now() + serverLeft * 1000, reason: stored.reason, context: stored.context }));
          } catch { /* abaikan */ }
          setState({ remaining: serverLeft, reason: stored.reason });
        } else {
          try { sessionStorage.removeItem(storageKey); } catch { /* abaikan */ }
          setState({ remaining: 0, reason: "" });
        }
      }).catch(() => {
        // Server tidak dapat dijangkau: tetap tampilkan batas tersimpan agar tidak ada celah percobaan.
        setState({ remaining: left, reason: stored.reason });
      });
    };
    restore();
    const onChange = (event: Event) => { if ((event as CustomEvent).detail === storageKey) restore(); };
    window.addEventListener(LOCK_EVENT, onChange);
    return () => window.removeEventListener(LOCK_EVENT, onChange);
  }, [storageKey, verify]);

  const locked = state.remaining > 0;
  useEffect(() => {
    if (!locked) return;
    const timer = setInterval(() => setState((current) => ({ ...current, remaining: Math.max(0, current.remaining - 1) })), 1000);
    return () => clearInterval(timer);
  }, [locked]);

  return state;
}

/** Notifikasi kunci yang tetap tampil selama masa kunci; penyebab dan sisa waktu selalu terlihat. */
export function LockNotice({ remaining, reason, title, hint }: { remaining: number; reason: string; title: string; hint: string }) {
  if (remaining <= 0) return null;
  return (
    <Alert variant="destructive" role="alert" className="rounded-2xl">
      <LockKeyhole className="size-4" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>{reason}</p>
        <p className="mt-1">Coba lagi dalam <strong className="font-mono tabular-nums">{formatCountdown(remaining)}</strong>. {hint}</p>
      </AlertDescription>
    </Alert>
  );
}
