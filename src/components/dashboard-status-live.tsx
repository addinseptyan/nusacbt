"use client";

import { Activity, ArrowRight } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { DashboardPieChart } from "@/components/dashboard-pie-chart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { DashboardStatusSnapshot } from "@/lib/dashboard-data";

// Pembaruan status peserta dan monitoring tes. 15 detik cukup untuk pemantauan ujian,
// ringan untuk server LAN, dan dijeda saat tab tidak terlihat.
export const DASHBOARD_STATUS_REFRESH_MS = 15_000;
const STATUS_ENDPOINT = "/api/admin/dashboard/status";

const cardClass = "rounded-[18px] bg-card ring-1 ring-border shadow-[0_8px_30px_rgba(29,58,46,0.035)]";

type StatusContextValue = {
  snapshot: DashboardStatusSnapshot | null;
  updatedLabel: string | null;
  failed: boolean;
};

const StatusContext = createContext<StatusContextValue>({ snapshot: null, updatedLabel: null, failed: false });

function formatTime(date: Date) {
  return date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

export function DashboardStatusProvider({
  initial,
  children,
}: {
  initial: DashboardStatusSnapshot | null;
  children: ReactNode;
}) {
  const [snapshot, setSnapshot] = useState<DashboardStatusSnapshot | null>(initial);
  const [updatedLabel, setUpdatedLabel] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    if (!initial) return;
    let cancelled = false;
    let timer: number | undefined;
    let controller: AbortController | null = null;

    const schedule = () => {
      if (cancelled) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, DASHBOARD_STATUS_REFRESH_MS);
    };

    async function refresh() {
      if (cancelled) return;
      // Tab tidak terlihat: tidak mengambil data. Pembaruan dilanjutkan saat tab kembali terlihat.
      if (document.visibilityState === "hidden") return;
      if (inFlight.current) return;
      inFlight.current = true;
      controller = new AbortController();
      try {
        const response = await fetch(STATUS_ENDPOINT, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const next = (await response.json()) as DashboardStatusSnapshot;
        if (cancelled) return;
        setSnapshot(next);
        setUpdatedLabel(formatTime(new Date()));
        setFailed(false);
      } catch (error) {
        if (cancelled || (error instanceof DOMException && error.name === "AbortError")) return;
        setFailed(true);
      } finally {
        inFlight.current = false;
        controller = null;
        schedule();
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible") {
        window.clearTimeout(timer);
        void refresh();
      }
    }

    schedule();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [initial]);

  return <StatusContext.Provider value={{ snapshot, updatedLabel, failed }}>{children}</StatusContext.Provider>;
}

function RefreshNote() {
  const { updatedLabel, failed } = useContext(StatusContext);
  return (
    <p className="mt-1 text-[11px] text-muted-foreground" aria-live="polite">
      {failed
        ? "Gagal memperbarui. Mencoba lagi otomatis."
        : `Diperbarui otomatis tiap ${DASHBOARD_STATUS_REFRESH_MS / 1000} detik${updatedLabel ? ` · terakhir ${updatedLabel}` : ""}.`}
    </p>
  );
}

// Kartu monitoring: status peserta per pelaksanaan tes.
export function DashboardMonitoringCard() {
  const { snapshot } = useContext(StatusContext);
  if (!snapshot) return null;
  const rows = snapshot.examMonitoringRows;
  return (
    <Card className={`${cardClass} mt-4 gap-0 p-5 sm:p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-300">
            <Activity className="size-[18px]" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[14px] font-bold">Monitoring pelaksanaan tes</h2>
              <Badge variant="secondary" className="rounded-full text-[10px]">
                {rows.length} pelaksanaan
              </Badge>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Ringkasan status peserta terbaru per pelaksanaan (zona {snapshot.defaultTimeZone}).
            </p>
            <RefreshNote />
          </div>
        </div>
        <Button asChild variant="ghost" className="h-9 rounded-lg text-[11px] font-semibold text-primary">
          <Link href="/data-tes/monitoring" prefetch={false}>
            Buka monitoring <ArrowRight className="size-3.5" />
          </Link>
        </Button>
      </div>
      {rows.length > 0 ? (
        <div className="mt-4 overflow-x-auto" data-testid="dashboard-monitoring-table-container">
          <table className="w-full min-w-[780px] text-left text-xs" aria-label="Monitoring pelaksanaan tes">
            <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2.5 font-semibold">Tes &amp; Pelaksanaan</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">Jadwal ({snapshot.defaultTimeZone})</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Peserta</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Belum mulai</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Mengerjakan</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Menunggu</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Dikumpulkan</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Waktu habis</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row) => (
                <tr key={row.runId} data-testid="dashboard-monitoring-row" className="align-middle">
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold text-foreground">
                      <span className="break-words">{row.testName}</span>
                      <Badge variant={row.live ? "default" : "outline"} className="text-[10px]">
                        {row.live ? "Berlangsung" : row.published ? "Dirilis" : "Draf"}
                      </Badge>
                      {row.testTags.map((tag) => (
                        <Badge key={tag} variant="secondary" className="rounded-full text-[10px] font-medium">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {row.kind === "regular" ? "Reguler" : row.kind === "makeup" ? "Susulan" : "Remidi"} · {row.runLabel} · {row.periodName}
                    </p>
                  </td>
                  <td className="px-3 py-3 text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">
                    {row.startLocal}–{row.endLocal}
                  </td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums">{row.totalParticipants}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">{row.notStartedCount}</td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums text-blue-700 dark:text-blue-300">{row.workingCount}</td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums text-amber-700 dark:text-amber-300">{row.waitingCount}</td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">{row.submittedCount}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">{row.timeExpiredCount}</td>
                  <td className="px-3 py-3 text-right">
                    <Button asChild variant="outline" size="sm" className="h-7 rounded-lg px-2.5 text-[11px]">
                      <Link href={`/data-tes/monitoring?tes=${row.examTestId}`} prefetch={false}>
                        Detail
                      </Link>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/30 px-4 py-6 text-center">
          <Activity className="size-5 text-muted-foreground/55" />
          <p className="mt-2 text-[12px] font-semibold text-foreground">Belum ada pelaksanaan tes untuk dipantau</p>
          <p className="mt-1 text-[11px] leading-5 text-muted-foreground">Buat dan jadwalkan pelaksanaan di Daftar Tes agar status pengerjaan tampil di sini.</p>
        </div>
      )}
    </Card>
  );
}

// Kartu status peserta: pie chart login dan pengerjaan tes.
export function DashboardParticipantStatusCard() {
  const { snapshot } = useContext(StatusContext);
  if (!snapshot) return null;
  const status = snapshot.participantStatus;
  return (
    <Card className={`${cardClass} mt-4 gap-0 p-5 sm:p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Status peserta</p>
          <h2 className="mt-1 text-lg font-bold tracking-tight">
            {status.periodNames.length > 0 ? `Periode login aktif: ${status.periodNames.join(", ")}` : "Belum ada periode login aktif"}
          </h2>
          <RefreshNote />
        </div>
        <Badge variant="outline" className="rounded-full">{status.total} peserta</Badge>
      </div>
      <div className="mt-5 grid gap-6 md:grid-cols-2">
        <DashboardPieChart
          title="Login peserta"
          description="Sudah pernah masuk dibanding belum pernah masuk. Klik keterangan untuk melihat daftar peserta."
          emptyText="Belum ada peserta pada periode aktif."
          data={[
            { label: "Sudah login", value: status.loggedIn, color: "#059669", href: "/data-peserta/akun/status-login?filter=sudah" },
            { label: "Belum login", value: status.notLoggedIn, color: "#cbd5e1", href: "/data-peserta/akun/status-login?filter=belum" },
          ]}
        />
        <DashboardPieChart
          title="Pengerjaan tes"
          description="Belum mulai, sedang mengerjakan, atau sudah selesai. Klik keterangan untuk melihat daftar peserta."
          emptyText="Belum ada peserta pada periode aktif."
          data={[
            { label: "Belum mulai", value: status.notStarted, color: "#cbd5e1", href: "/data-tes/monitoring/pengerjaan?filter=belum" },
            { label: "Sedang mengerjakan", value: status.inProgress, color: "#d97706", href: "/data-tes/monitoring/pengerjaan?filter=mengerjakan" },
            { label: "Selesai", value: status.finished, color: "#2563eb", href: "/data-tes/monitoring/pengerjaan?filter=selesai" },
          ]}
        />
      </div>
    </Card>
  );
}
