"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Copy, Maximize2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { TOKEN_ZONE_OFFSETS } from "@/lib/exam-token-date.mjs";
import type { AccessTokenRecord } from "@/lib/exam-token-types";
import { loadLiveTokenView, type LiveTokenSlot, type LiveTokenView } from "@/app/data-tes/token/live-actions";

export type Zone = "WIB" | "WITA" | "WIT";

// Posisi scroll dicatat sebelum refresh data dan dipulihkan setelah data baru tampil.
// Dibatasi waktu agar posisi lama dari halaman lain tidak terpakai.
let keptScroll: { y: number; at: number } | null = null;

export function refreshKeepingScroll(router: { refresh: () => void }) {
  keptScroll = { y: window.scrollY, at: Date.now() };
  router.refresh();
}

export function consumeKeptScroll() {
  const kept = keptScroll;
  keptScroll = null;
  if (!kept || Date.now() - kept.at > 5000) return null;
  return kept.y;
}

export function useServerNow(serverNow: string) {
  const router = useRouter(); const [clock, setClock] = useState({ serverNow, elapsed: 0 });
  useEffect(() => {
    const started = performance.now();
    const timer = window.setInterval(() => setClock({ serverNow, elapsed: performance.now() - started }), 1000);
    return () => window.clearInterval(timer);
  }, [serverNow]);
  useEffect(() => {
    // Jam monotonic/timer browser bisa tertunda ketika tab atau perangkat tidur.
    // Sinkronkan lagi dengan database saat admin kembali ke halaman.
    let lastRefresh = -Infinity;
    const refresh = () => {
      if (document.visibilityState !== "visible" || performance.now() - lastRefresh < 1000) return;
      lastRefresh = performance.now(); refreshKeepingScroll(router);
    };
    const pageShow = (event: PageTransitionEvent) => { if (event.persisted) refresh(); };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", pageShow);
    return () => { document.removeEventListener("visibilitychange", refresh); window.removeEventListener("focus", refresh); window.removeEventListener("pageshow", pageShow); };
  }, [router]);
  return Date.parse(serverNow) + (clock.serverNow === serverNow ? clock.elapsed : 0);
}

export function formatTime(value: string, zone: Zone) {
  const date = new Date(Date.parse(value) + TOKEN_ZONE_OFFSETS[zone] * 3_600_000); const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} ${zone}`;
}


export type { TokenStatus } from "@/app/data-tes/token/token-status";
export { tokenStatus } from "@/app/data-tes/token/token-status";
import { tokenStatus } from "@/app/data-tes/token/token-status";

export function remaining(token: AccessTokenRecord | null, now: number) {
  const seconds = token && tokenStatus(token, now) === "Aktif" ? Math.max(0, Math.ceil((Date.parse(token.expiresAt) - now) / 1000)) : 0;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds % 3600 / 60))}:${pad(seconds % 60)}`;
}

export function tokenName(token: AccessTokenRecord) {
  if (token.scope === "global") return "Token global";
  return token.testId ? `${token.currentTestName ?? token.testNameSnapshot ?? "Tes"} · #${token.testId}${token.periodName ? ` · ${token.periodName}` : ""}` : `${token.testNameSnapshot ?? "Tes"} (tes dihapus)`;
}

export function TokenCode({ token, label, now }: { token: AccessTokenRecord | null; label: string; now: number }) {
  const code = token?.code;
  const status = token ? tokenStatus(token, now) : null;
  const inactive = Boolean(status && status !== "Aktif");
  const text = !token ? "Belum ada" : code ?? (token.codeStatus === "legacy" ? "Kode lama tidak tersedia" : token.codeStatus === "corrupt" ? "Data token tidak dapat dibuka" : "Kunci tidak tersedia");
  async function copy() {
    if (!code || inactive) return;
    try { if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable"); await navigator.clipboard.writeText(code); toast.success("Kode disalin; bagikan hanya kepada pihak berwenang."); }
    catch { toast.error("Penyalinan otomatis tidak tersedia. Pilih kode untuk menyalin manual."); }
  }
  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    <span aria-label={label} className={code ? `font-mono text-xl font-bold tracking-[0.16em] ${inactive ? "text-muted-foreground" : "text-foreground"}` : "text-xs font-medium text-muted-foreground"}>{text}</span>
    {inactive && <Badge variant="secondary" className="border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">{status} · tidak berlaku</Badge>}
    {code && !inactive && <Button type="button" variant="ghost" size="icon" className="size-9" aria-label={`Salin ${label.toLowerCase()}`} onClick={copy}><Copy className="size-4" /></Button>}
    {token && code && !inactive && <LiveTokenButton token={token} label={label} />}
  </div>;
}

const LIVE_POLL_MS = 3000;

type LiveTokenOpener = { open: (slotKey: string, initial: AccessTokenRecord) => void };
const LiveTokenContext = createContext<LiveTokenOpener | null>(null);

// Modal disimpan di level halaman, bukan di kartu token. Dengan begitu modal tidak tertutup sendiri
// saat token habis atau kartunya hilang dari daftar; yang menutup hanya pengguna.
export function LiveTokenProvider({ children }: { children: ReactNode }) {
  const [live, setLive] = useState<{ slotKey: string; initial: AccessTokenRecord } | null>(null);
  const opener = useMemo<LiveTokenOpener>(() => ({ open: (slotKey, initial) => setLive({ slotKey, initial }) }), []);
  return <LiveTokenContext.Provider value={opener}>
    {children}
    {live && <LiveTokenModal key={live.slotKey} slotKey={live.slotKey} initial={live.initial} onClose={() => setLive(null)} />}
  </LiveTokenContext.Provider>;
}

export function LiveTokenButton({ token, label }: { token: AccessTokenRecord; label: string }) {
  const opener = useContext(LiveTokenContext);
  const slotKey = token.scope === "global" ? "global" : `token:${token.id}`;
  return <Button type="button" variant="ghost" size="icon" className="size-9" aria-label={`Buka layar penuh ${label.toLowerCase()}`} onClick={() => opener?.open(slotKey, token)}><Maximize2 className="size-4" /></Button>;
}

// Modal di tab yang sama, 88% lebar dan tinggi jendela. Slot global selalu mengikuti token
// global terbaru, sehingga saat rotasi otomatis aktif kode di modal ikut berganti.
function LiveTokenModal({ slotKey, initial, onClose }: { slotKey: string; initial: AccessTokenRecord; onClose: () => void }) {
  const [view, setView] = useState<LiveTokenView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [clock, setClock] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const slot: LiveTokenSlot = slotKey === "global" ? { kind: "global" } : { kind: "token", id: slotKey.slice("token:".length) };
    async function poll() {
      let result;
      try { result = await loadLiveTokenView(slot); }
      catch { result = { ok: false as const, error: "Koneksi ke server terputus. Mencoba lagi..." }; }
      if (cancelled) return;
      if (result.ok) {
        setView(result.view); setError(null);
        setOffset(Date.parse(result.view.serverNow) - Date.now());
      } else {
        setError(result.error);
      }
      timer = window.setTimeout(poll, LIVE_POLL_MS);
    }
    poll();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [slotKey]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const token = view ? view.token : initial;
  const nowMs = clock + offset;
  const status = token ? tokenStatus(token, nowMs) : null;
  const code = token && status === "Aktif" && token.code ? token.code : null;
  const footerZone: Zone = view?.defaultTimeZone ?? "WIB";

  async function copy() {
    if (!code) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(code);
      toast.success("Kode disalin; bagikan hanya kepada pihak berwenang.");
    } catch { toast.error("Penyalinan otomatis tidak tersedia. Pilih kode untuk menyalin manual."); }
  }

  // Lebar kode sekitar 0,66em per karakter pada font monospace dengan letter-spacing kecil.
  const fontSize = code ? `min(calc(80vw / ${code.length} / 0.66), 60dvh)` : undefined;

  return <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
    <DialogContent showCloseButton style={{ width: "88vw", maxWidth: "none", height: "88dvh" }} className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
      <DialogTitle className="sr-only">Token layar penuh</DialogTitle>
      <DialogDescription className="sr-only">Kode token ditampilkan besar untuk dibacakan atau ditulis di kelas.</DialogDescription>
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-5 py-3 pr-14 text-xs">
        <div className="min-w-0 truncate font-semibold">{token ? tokenName(token) : "Token global"} {token && <span className="font-normal text-muted-foreground">· Token #{token.id}</span>}</div>
        <div className="flex flex-wrap items-center gap-3">
          {view?.autoRotate && slotKey === "global" && <Badge variant="outline" className="rounded-full text-[10px]">Rotasi otomatis aktif</Badge>}
          {status === "Aktif"
            ? <Badge data-testid="token-modal-live" className="gap-1.5 rounded-full bg-primary px-2.5 text-white hover:bg-primary">
                <span aria-hidden="true" data-testid="token-modal-ping" className="relative flex size-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-80 motion-reduce:animate-none" />
                  <span className="relative inline-flex size-2 rounded-full bg-white" />
                </span>
                LIVE
              </Badge>
            : token ? <Badge variant="secondary" className="border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">{status} · tidak berlaku</Badge> : null}
          {token && <span className="font-mono text-sm font-bold tabular-nums" aria-label="Sisa waktu">{remaining(token, nowMs)}</span>}
        </div>
      </header>

      <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-hidden p-4">
        {code ? (
          <p aria-label={`Kode token ${token?.id ?? ""}`} style={{ fontSize }} className="select-all whitespace-nowrap font-mono font-bold leading-none tracking-[0.05em] text-foreground">
            {code}
          </p>
        ) : (
          <div className="max-w-xl text-center">
            <p className="text-lg font-semibold">
              {!token ? "Tidak ada token global aktif" : status === "Aktif" ? (token.codeStatus === "legacy" ? "Kode lama tidak tersedia" : token.codeStatus === "corrupt" ? "Data token tidak dapat dibuka" : "Kunci tidak tersedia") : "Token ini tidak berlaku lagi"}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">Tutup jendela ini lalu buka menu Token untuk mengaktifkan token.</p>
          </div>
        )}
        {view && view.keyStatus !== "ready" && (
          <p className="text-xs text-amber-700 dark:text-amber-300">Kunci dekripsi token belum siap ({view.keyStatus}). Periksa konfigurasi kunci di menu Token.</p>
        )}
        {error && <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{error}</p>}
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3 text-xs text-muted-foreground">
        <span className="tabular-nums">{token ? `Berakhir ${formatTime(token.expiresAt, footerZone)}` : ""}</span>
        {code && (
          <Button type="button" variant="outline" size="sm" onClick={copy}>
            <Copy className="size-4" /> Salin kode
          </Button>
        )}
      </footer>
    </DialogContent>
  </Dialog>;
}
