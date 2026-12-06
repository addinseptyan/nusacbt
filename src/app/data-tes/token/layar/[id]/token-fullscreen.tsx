"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy } from "lucide-react";
import { toast } from "sonner";

import { formatTime, remaining, tokenName, tokenStatus, useServerNow, type Zone } from "@/app/data-tes/token/token-display";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AccessTokenRecord, TokenKeyStatus } from "@/lib/exam-token-types";

// Status dan kode diperbarui dari server berkala agar token yang diganti atau dicabut
// tidak tampak aktif terlalu lama di layar penuh.
const REFRESH_MS = 15_000;

function unavailableText(token: AccessTokenRecord) {
  if (token.codeStatus === "legacy") return "Kode lama tidak tersedia";
  if (token.codeStatus === "corrupt") return "Data token tidak dapat dibuka";
  return "Kunci tidak tersedia";
}

export function TokenFullscreen({ token, serverNow, keyStatus, defaultTimeZone }: {
  token: AccessTokenRecord; serverNow: string; keyStatus: TokenKeyStatus; defaultTimeZone: Zone;
}) {
  const router = useRouter();
  const now = useServerNow(serverNow);
  const status = tokenStatus(token, now);
  const code = status === "Aktif" && token.code ? token.code : null;

  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [router]);

  async function copy() {
    if (!code) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(code);
      toast.success("Kode disalin; bagikan hanya kepada pihak berwenang.");
    } catch { toast.error("Penyalinan otomatis tidak tersedia. Pilih kode untuk menyalin manual."); }
  }

  // Ukuran dihitung dari jendela browser (vw/vh), bukan dari layar fisik. Lebar kode
  // sekitar 0,66em per karakter pada font monospace dengan letter-spacing kecil.
  const fontSize = code ? `min(calc(92vw / ${code.length} / 0.66), 62vh)` : undefined;

  return (
    <main className="flex min-h-dvh w-full flex-col bg-background text-foreground">
      <h1 className="sr-only">Token layar penuh</h1>
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-2.5 text-xs">
        <div className="min-w-0 truncate font-semibold">{tokenName(token)} <span className="font-normal text-muted-foreground">· Token #{token.id}</span></div>
        <div className="flex flex-wrap items-center gap-3">
          {status === "Aktif"
            ? <Badge className="rounded-full bg-emerald-600 text-white hover:bg-emerald-600 dark:bg-emerald-500 dark:text-emerald-950">Aktif</Badge>
            : <Badge variant="secondary" className="border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">{status} · tidak berlaku</Badge>}
          <span className="font-mono text-sm font-bold tabular-nums" aria-label="Sisa waktu">{remaining(token, now)}</span>
          <Link href="/data-tes/token" className="font-semibold text-primary underline">Kembali ke Token</Link>
        </div>
      </header>

      <section className="flex flex-1 flex-col items-center justify-center gap-4 overflow-hidden p-4">
        {code ? (
          <p
            aria-label={`Kode token ${token.id}`}
            style={{ fontSize }}
            className="select-all whitespace-nowrap font-mono font-bold leading-none tracking-[0.05em] text-foreground"
          >
            {code}
          </p>
        ) : (
          <div className="max-w-xl text-center">
            <p className="text-lg font-semibold">{status === "Aktif" && !token.code ? unavailableText(token) : "Token ini tidak berlaku lagi"}</p>
            <p className="mt-2 text-sm text-muted-foreground">Buka menu Token untuk melihat atau mengaktifkan token lain.</p>
          </div>
        )}
        {keyStatus !== "ready" && (
          <p className="text-xs text-amber-700 dark:text-amber-300">Kunci dekripsi token belum siap ({keyStatus}). Periksa konfigurasi kunci di menu Token.</p>
        )}
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
        <span className="tabular-nums">Berakhir {formatTime(token.expiresAt, defaultTimeZone)}</span>
        {code && (
          <Button type="button" variant="outline" size="sm" onClick={copy}>
            <Copy className="size-4" /> Salin kode
          </Button>
        )}
      </footer>
    </main>
  );
}
