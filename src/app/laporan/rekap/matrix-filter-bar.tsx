"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { FormCheckbox } from "@/components/form-checkbox";
import { FormDate } from "@/components/form-date";
import { FormSelect } from "@/components/form-select";
import { Button } from "@/components/ui/button";
import { MatrixTestFilter } from "./matrix-test-filter";

const field = "h-9 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm";

export type MatrixBarValues = {
  yearId: string;
  periodId: string;
  testId: string;
  className: string;
  student: string;
  kind: string;
  merge: boolean;
  from: string;
  to: string;
};

type Props = {
  years: Array<{ id: string; name: string }>;
  periods: Array<{ id: string; name: string; year: string | null }>;
  classes: string[];
  tests: Array<{ id: string; name: string; period: string; tags: string[] }>;
  unknownTestId: string | null;
  initial: MatrixBarValues;
  zone: string;
  zoneExplicit: boolean;
  showAll: boolean;
};

// Kunci kategori selalu ada (seperti form GET), jadi URL kosong tidak mengaktifkan filter otomatis.
function queryOf(v: MatrixBarValues, zone: string, zoneExplicit: boolean, showAll: boolean) {
  const p = new URLSearchParams();
  if (v.yearId) p.set("tahun", v.yearId);
  if (v.periodId) p.set("periode", v.periodId);
  if (v.testId) p.set("tes", v.testId);
  if (v.className) p.set("kelas", v.className);
  const student = v.student.trim();
  if (student) p.set("siswa", student);
  p.set("kategori", v.kind);
  if (v.kind === "regular" && v.merge) p.set("gabung", "1");
  if (v.from) p.set("dari", v.from);
  if (v.to) p.set("sampai", v.to);
  if (zoneExplicit || zone !== "WIB") p.set("zona", zone);
  if (showAll) p.set("semua", "1");
  return p.toString();
}

export function MatrixFilterBar({ years, periods, classes, tests, unknownTestId, initial, zone, zoneExplicit, showAll }: Props) {
  const router = useRouter();
  const [v, setV] = useState<MatrixBarValues>(initial);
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
    setV(JSON.parse(serverJson) as MatrixBarValues);
  }, [serverQuery, serverJson]);

  function go(next: MatrixBarValues, all = false) {
    const q = queryOf(next, zone, zoneExplicit, all);
    setV(next);
    if (q === serverQuery) {
      pending.current = null;
      return;
    }
    pending.current = q;
    router.replace(`/laporan/rekap?${q}`, { scroll: false });
  }
  const set = (patch: Partial<MatrixBarValues>) => go({ ...v, ...patch });

  // Kata cari siswa diterapkan setelah berhenti mengetik 400 ms.
  useEffect(() => {
    const q = queryOf(v, zone, zoneExplicit, showAll);
    if (q === serverQuery || q === pending.current) return undefined;
    const timer = window.setTimeout(() => {
      pending.current = q;
      router.replace(`/laporan/rekap?${q}`, { scroll: false });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [v, serverQuery, zone, zoneExplicit, showAll, router]);

  return (
    <form onSubmit={(event) => event.preventDefault()} className="mt-4 grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <label htmlFor="matrix-year" className="mb-1 block text-xs font-semibold">Tahun ajaran</label>
        <FormSelect id="matrix-year" value={v.yearId} onChange={(event) => set({ yearId: event.target.value })} className={field}>
          <option value="">Semua tahun</option>
          {years.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </FormSelect>
      </div>
      <div>
        <label htmlFor="matrix-period" className="mb-1 block text-xs font-semibold">Periode</label>
        <FormSelect id="matrix-period" value={v.periodId} onChange={(event) => set({ periodId: event.target.value })} className={field}>
          <option value="">Semua periode</option>
          {periods.map((x) => <option key={x.id} value={x.id}>{`${x.name}${x.year ? ` · ${x.year}` : " · belum dipetakan"}`}</option>)}
        </FormSelect>
      </div>
      <div>
        <label htmlFor="matrix-class" className="mb-1 block text-xs font-semibold">Kelas / rombel</label>
        <FormSelect id="matrix-class" value={v.className} onChange={(event) => set({ className: event.target.value })} className={field}>
          <option value="">Semua kelas</option>
          {classes.map((x) => <option key={x} value={x}>{x}</option>)}
        </FormSelect>
      </div>
      <MatrixTestFilter tests={tests} value={v.testId} onChange={(id) => set({ testId: id })} unknownTestId={unknownTestId} />
      <div>
        <label htmlFor="matrix-kind" className="mb-1 block text-xs font-semibold">Jenis ujian</label>
        <FormSelect
          id="matrix-kind"
          value={v.kind}
          onChange={(event) => {
            const kind = event.target.value;
            set({ kind, merge: kind === "regular" ? v.merge : false });
          }}
          className={field}
        >
          <option value="regular">Reguler</option>
          <option value="makeup">Susulan</option>
          <option value="remedial">Remidi</option>
        </FormSelect>
      </div>
      <label className="flex h-9 items-center gap-2 rounded-lg border border-input px-3 text-xs font-semibold">
        <FormCheckbox checked={v.merge} disabled={v.kind !== "regular"} onChange={(event) => set({ merge: event.target.checked })} className="size-4 accent-primary" />
        Gabungkan nilai Reguler + Susulan
      </label>
      <div>
        <label htmlFor="matrix-from" className="mb-1 block text-xs font-semibold">Selesai dari tanggal</label>
        <FormDate id="matrix-from" min="2000-01-01" max="2100-12-31" value={v.from} onChange={(event) => set({ from: event.target.value })} className={field} />
      </div>
      <div>
        <label htmlFor="matrix-to" className="mb-1 block text-xs font-semibold">Selesai sampai tanggal</label>
        <FormDate id="matrix-to" min="2000-01-01" max="2100-12-31" value={v.to} onChange={(event) => set({ to: event.target.value })} className={field} />
      </div>
      <div>
        <span className="mb-1 block text-xs font-semibold">Zona waktu</span>
        <div className="flex h-9 items-center rounded-lg border border-input bg-muted/40 px-3 text-sm font-medium text-muted-foreground">{zone} · Pengaturan Aplikasi</div>
      </div>
      <div>
        <label htmlFor="matrix-student" className="mb-1 block text-xs font-semibold">Siswa / nomor / NISN</label>
        <input
          id="matrix-student"
          value={v.student}
          maxLength={100}
          onChange={(event) => setV({ ...v, student: event.target.value })}
          placeholder="Cari siswa"
          className={field}
        />
      </div>
      <div className="flex flex-wrap items-end gap-2 lg:col-span-2">
        <Button asChild size="lg" variant="outline"><Link href="/laporan/rekap?semua=1" prefetch={false} scroll={false}>Tampilkan semua</Link></Button>
        <Button asChild size="lg" variant="ghost"><Link href="/laporan/rekap" prefetch={false} scroll={false}><RotateCcw className="size-4" /> Reset</Link></Button>
      </div>
    </form>
  );
}
