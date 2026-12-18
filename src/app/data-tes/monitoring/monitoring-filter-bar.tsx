"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CalendarX2, RotateCcw } from "lucide-react";
import { FormDate } from "@/components/form-date";
import { FormSelect } from "@/components/form-select";
import { Button } from "@/components/ui/button";
import type { MonitoringOption } from "./monitoring-data";
import { SearchableTest } from "./searchable-test";

const field = "h-9 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm";
const ORDER_OPTIONS: Array<[string, string]> = [
  ["time_desc", "Waktu terbaru"],
  ["time_asc", "Waktu terlama"],
  ["score_desc", "Nilai tertinggi"],
  ["score_asc", "Nilai terendah"],
  ["student_asc", "Nama peserta A–Z"],
  ["student_desc", "Nama peserta Z–A"],
  ["test_asc", "Nama tes A–Z"],
  ["test_desc", "Nama tes Z–A"],
];

export type MonitoringBarValues = {
  yearId: string;
  testId: string;
  className: string;
  kind: string;
  status: string;
  from: string;
  to: string;
  order: string;
};

type Props = {
  tests: MonitoringOption[];
  years: Array<{ id: string; name: string }>;
  classes: string[];
  statusOptions: Array<[string, string]>;
  initial: MonitoringBarValues;
  zone: string;
  zoneExplicit: boolean;
  showAll: boolean;
};

// Kunci selalu ada (seperti form GET), jadi URL tidak kosong dan filter otomatis tidak aktif lagi.
function queryOf(v: MonitoringBarValues, zone: string, zoneExplicit: boolean, showAll: boolean) {
  const p = new URLSearchParams();
  if (v.yearId) p.set("tahun", v.yearId);
  if (v.testId) p.set("tes", v.testId);
  if (v.className) p.set("kelas", v.className);
  if (v.kind) p.set("kategori", v.kind);
  if (v.status) p.set("status", v.status);
  if (v.from) p.set("dari", v.from);
  if (v.to) p.set("sampai", v.to);
  p.set("urut", v.order);
  if (zoneExplicit || zone !== "WIB") p.set("zona", zone);
  if (showAll) p.set("semua", "1");
  return p.toString();
}

export function MonitoringFilterBar({ tests, years, classes, statusOptions, initial, zone, zoneExplicit, showAll }: Props) {
  const router = useRouter();
  const [v, setV] = useState<MonitoringBarValues>(initial);
  const serverQuery = queryOf(initial, zone, zoneExplicit, showAll);
  const serverJson = JSON.stringify(initial);
  const pending = useRef<string | null>(null);

  // Ikuti URL bila berubah dari luar (Reset, Tampilkan semua, tombol kembali).
  useEffect(() => {
    if (pending.current !== null && serverQuery === pending.current) {
      pending.current = null;
      return;
    }
    pending.current = null;
    setV(JSON.parse(serverJson) as MonitoringBarValues);
  }, [serverQuery, serverJson]);

  function go(next: MonitoringBarValues, all = false) {
    const q = queryOf(next, zone, zoneExplicit, all);
    setV(next);
    if (q === serverQuery) {
      pending.current = null;
      return;
    }
    pending.current = q;
    router.replace(`/data-tes/monitoring?${q}`, { scroll: false });
  }
  const set = (patch: Partial<MonitoringBarValues>) => go({ ...v, ...patch });
  const hasDates = Boolean(v.from || v.to);

  return (
    <form onSubmit={(event) => event.preventDefault()} className="mt-4 grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <SearchableTest options={tests} value={v.testId} onChange={(id) => set({ testId: id })} />
      <div>
        <label htmlFor="monitor-year" className="mb-1 block text-xs font-semibold">Tahun ajaran</label>
        <FormSelect id="monitor-year" value={v.yearId} onChange={(event) => set({ yearId: event.target.value })} className={field}>
          <option value="">Semua tahun</option>
          {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
        </FormSelect>
      </div>
      <div>
        <label htmlFor="monitor-class" className="mb-1 block text-xs font-semibold">Kelas / rombel</label>
        <FormSelect id="monitor-class" value={v.className} onChange={(event) => set({ className: event.target.value })} className={field}>
          <option value="">Semua kelas</option>
          {classes.map((c) => <option key={c} value={c}>{c}</option>)}
        </FormSelect>
      </div>
      <div>
        <label htmlFor="monitor-kind" className="mb-1 block text-xs font-semibold">Kategori tes</label>
        <FormSelect id="monitor-kind" value={v.kind} onChange={(event) => set({ kind: event.target.value })} className={field}>
          <option value="">Semua kategori</option>
          <option value="regular">Reguler</option>
          <option value="makeup">Susulan</option>
          <option value="remedial">Remidi</option>
        </FormSelect>
      </div>
      <div>
        <label htmlFor="monitor-status" className="mb-1 block text-xs font-semibold">Status peserta</label>
        <FormSelect id="monitor-status" value={v.status} onChange={(event) => set({ status: event.target.value })} className={field}>
          <option value="">Semua status</option>
          {statusOptions.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </FormSelect>
      </div>
      <div>
        <label htmlFor="monitor-from" className="mb-1 block text-xs font-semibold">Tanggal jadwal dari</label>
        <FormDate id="monitor-from" min="2000-01-01" max="2100-12-31" value={v.from} onChange={(event) => set({ from: event.target.value })} className={field} />
      </div>
      <div>
        <label htmlFor="monitor-to" className="mb-1 block text-xs font-semibold">Tanggal jadwal sampai</label>
        <FormDate id="monitor-to" min="2000-01-01" max="2100-12-31" value={v.to} onChange={(event) => set({ to: event.target.value })} className={field} />
      </div>
      <div>
        <span className="mb-1 block text-xs font-semibold">Zona waktu</span>
        <div className="flex h-9 items-center rounded-lg border border-input bg-muted/40 px-3 text-sm font-medium text-muted-foreground">{zone} · Pengaturan Aplikasi</div>
      </div>
      <div>
        <label htmlFor="monitor-order" className="mb-1 block text-xs font-semibold">Urutkan</label>
        <FormSelect id="monitor-order" value={v.order} onChange={(event) => set({ order: event.target.value })} className={field}>
          {ORDER_OPTIONS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </FormSelect>
      </div>
      <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-3">
        <Button asChild size="lg" variant="outline"><Link href="/data-tes/monitoring?semua=1" prefetch={false} scroll={false}>Tampilkan semua</Link></Button>
        <Button type="button" size="lg" variant="outline" disabled={!hasDates} onClick={() => go({ ...v, from: "", to: "" }, true)}>
          <CalendarX2 className="size-4" /> Hapus tanggal
        </Button>
        <Button asChild size="lg" variant="ghost"><Link href="/data-tes/monitoring" prefetch={false} scroll={false}><RotateCcw className="size-4" /> Reset</Link></Button>
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">
        Hapus tanggal mengosongkan dua tanggal jadwal dan menampilkan semua tanggal. Filter lain tetap berlaku.
      </p>
    </form>
  );
}
