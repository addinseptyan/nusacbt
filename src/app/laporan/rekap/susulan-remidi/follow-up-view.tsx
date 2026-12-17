"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarClock, ChevronLeft, ChevronRight, ExternalLink, Hourglass, RotateCcw, Search, X } from "lucide-react";

import { ExcelExportDialog } from "@/components/excel-export-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  FILTER_LABEL,
  applyFilters,
  applySearch,
  filtersToParams,
  formatScore,
  removeFilter,
  toggleFilter,
  type FollowUpFilter,
  type FollowUpItem,
} from "@/lib/followup-report.mjs";

type Field = FollowUpFilter["field"];
type SortKey = "name" | "nisn" | "class" | "test" | "score";
type SortState = { key: SortKey; dir: "asc" | "desc" } | null;
type TableKind = "susulan" | "remidi";

const PAGE_SIZES = [25, 50, 100];

export type FollowUpViewProps = {
  periodName: string;
  periodId: string;
  tests: Array<{ id: string; name: string; method: "highest" | "average" }>;
  kkm: number | null;
  belum: number | null;
  susulan: FollowUpItem[];
  remidi: FollowUpItem[];
};

function exportUrl(base: string, kind: TableKind, periodId: string, kkm: number | null, filters: FollowUpFilter[], query: string) {
  const params = filtersToParams(filters, query);
  params.set("jenis", kind);
  params.set("periode", periodId);
  params.set("kkm", kkm === null ? "" : String(kkm));
  return `${base}?${params.toString()}`;
}

// Klik header: naik → turun → kembali ke urutan awal.
function nextSort(prev: SortState, key: SortKey): SortState {
  if (!prev || prev.key !== key) return { key, dir: "asc" };
  if (prev.dir === "asc") return { key, dir: "desc" };
  return null;
}

function sortRows(rows: FollowUpItem[], sort: SortState): FollowUpItem[] {
  if (!sort) return rows;
  const pick = (r: FollowUpItem): string | number =>
    sort.key === "name" ? r.name
      : sort.key === "nisn" ? r.nisn
        : sort.key === "class" ? r.className
          : sort.key === "test" ? r.testName
            : (r.score ?? -1);
  const sign = sort.dir === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const x = pick(a.row);
      const y = pick(b.row);
      const c = typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), "id", { numeric: true, sensitivity: "base" });
      return c * sign || a.index - b.index;
    })
    .map((x) => x.row);
}

function SearchBox({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative w-full sm:max-w-md">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        aria-label={`Cari di tabel ${label}`}
        placeholder="Cari nama, NISN, kelas, atau nama tes"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full min-w-0 rounded-lg border border-input bg-background pr-3 pl-9 text-sm"
      />
    </div>
  );
}

function PickCell({ value, field, filters, onPick }: { value: string; field: Field; filters: FollowUpFilter[]; onPick: (f: Field, v: string) => void }) {
  const active = filters.some((f) => f.field === field && f.value === value);
  return (
    <button
      type="button"
      onClick={() => onPick(field, value)}
      aria-pressed={active}
      title={`Filter ${FILTER_LABEL[field]}: ${value}`}
      className={`-mx-1 rounded px-1 text-left underline-offset-2 hover:text-primary hover:underline ${active ? "font-semibold text-primary underline" : ""}`}
    >
      {value}
    </button>
  );
}

function SortHeader({ label, sortKey, sort, onSort, align = "left" }: {
  label: string; sortKey: SortKey; sort: SortState; onSort: (k: SortKey) => void; align?: "left" | "right";
}) {
  const active = sort?.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  const ariaSort = !active ? "none" : sort.dir === "asc" ? "ascending" : "descending";
  return (
    <th scope="col" aria-sort={ariaSort} className={`p-3 ${align === "right" ? "text-right" : "text-left"}`}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        title={`Urutkan berdasarkan ${label}`}
        className={`inline-flex items-center gap-1 rounded-md px-1 -mx-1 font-semibold transition-colors hover:text-foreground ${active ? "text-foreground" : ""}`}
      >
        {label}
        <Icon className={`size-3.5 ${active ? "text-primary" : "opacity-50"}`} aria-hidden="true" />
      </button>
    </th>
  );
}

function FilterBar({ label, filters, onRemove }: { label: string; filters: FollowUpFilter[]; onRemove: (f: FollowUpFilter) => void }) {
  return (
    <div data-filters={label} className="flex flex-wrap gap-2">
      {!filters.length && <p className="text-xs text-muted-foreground">Klik nama, kelas, atau nama tes di tabel untuk memfilter.</p>}
      {filters.map((f) => (
        <Badge key={`${f.field}:${f.value}`} variant="secondary" className="gap-1 py-1 pr-1 pl-2.5">
          <span className="text-muted-foreground">{FILTER_LABEL[f.field]}:</span> {f.value}
          <button
            type="button"
            onClick={() => onRemove(f)}
            aria-label={`Hapus filter ${FILTER_LABEL[f.field]} ${f.value}`}
            className="ml-0.5 rounded-full p-0.5 hover:bg-background/80"
          >
            <X className="size-3" />
          </button>
        </Badge>
      ))}
    </div>
  );
}

function Pager({ label, total, page, pages, size, onPage, onSize }: {
  label: string; total: number; page: number; pages: number; size: number; onPage: (p: number) => void; onSize: (n: number) => void;
}) {
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t p-4 text-xs">
      <span>Menampilkan {from}–{to} dari {total} baris</span>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5">
          Per halaman
          <Select value={String(size)} onValueChange={(val) => onSize(Number(val))}>
            <SelectTrigger aria-label={`Baris per halaman ${label}`} className="h-8 w-20">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_SIZES.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)} className="rounded-lg">
          <ChevronLeft className="size-4" /> Sebelumnya
        </Button>
        <span className="tabular-nums">Halaman {page} dari {pages}</span>
        <Button type="button" size="sm" variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)} className="rounded-lg">
          Berikutnya <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

// "N baris · M siswa": satu baris adalah satu pasangan siswa dan tes.
function countLabel(filtered: FollowUpItem[], all: FollowUpItem[], active: boolean) {
  const students = new Set(filtered.map((r) => r.nisn)).size;
  const totalStudents = new Set(all.map((r) => r.nisn)).size;
  return active
    ? `${filtered.length} dari ${all.length} baris · ${students} siswa`
    : `${all.length} baris · ${totalStudents} siswa`;
}

type PanelProps = {
  kind: TableKind;
  title: string;
  description: string;
  rows: FollowUpItem[];
  periodName: string;
  periodId: string;
  kkm: number | null;
  scoreTitle?: string;
  hidden: boolean;
};

// Setiap tabel punya state sendiri (filter, pencarian, urutan, halaman). Tidak di-unmount saat pindah tab.
function TablePanel({ kind, title, description, rows, periodName, periodId, kkm, scoreTitle, hidden }: PanelProps) {
  const [filters, setFilters] = useState<FollowUpFilter[]>([]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortState>(null);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const active = filters.length > 0 || query.trim() !== "";
  const filtered = sortRows(applySearch(applyFilters(rows, filters), query), sort);
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const current = Math.min(page, pages);
  const visible = filtered.slice((current - 1) * size, current * size);

  const pick = (field: Field, value: string) => { setFilters((prev) => toggleFilter(prev, field, value)); setPage(1); };
  const remove = (f: FollowUpFilter) => { setFilters((prev) => removeFilter(prev, f)); setPage(1); };
  const search = (v: string) => { setQuery(v); setPage(1); };
  const sortBy = (k: SortKey) => { setSort((prev) => nextSort(prev, k)); setPage(1); };
  const reset = () => { setFilters([]); setQuery(""); setPage(1); };

  return (
    <div hidden={hidden} role="tabpanel" aria-label={`Tabel ${title}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b p-5">
        <div>
          <h2 className="font-bold">{title}</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{countLabel(filtered, rows, active)}</Badge>
            <ExcelExportDialog
              label={`Unduh Excel ${title}`}
              size="sm"
              previewUrl={exportUrl("/laporan/rekap/susulan-remidi/pratinjau", kind, periodId, kkm, filters, query)}
              downloadUrl={exportUrl("/laporan/rekap/susulan-remidi/unduh", kind, periodId, kkm, filters, query)}
              defaultName={`${title} - ${periodName}`}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 border-b p-4">
        <div className="flex flex-wrap items-center gap-3">
          <SearchBox label={title} value={query} onChange={search} />
          {active && (
            <Button type="button" variant="ghost" size="sm" onClick={reset} className="rounded-lg">
              <X className="size-4" /> Reset filter
            </Button>
          )}
        </div>
        <FilterBar label={title} filters={filters} onRemove={remove} />
      </div>

      {!filtered.length ? (
        <p className="p-4 text-sm text-muted-foreground">{active ? "Tidak ada siswa yang cocok dengan pencarian atau filter." : "Tidak ada siswa."}</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table aria-label={title} className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="p-3 text-left">No</th>
                  <SortHeader label="Nama" sortKey="name" sort={sort} onSort={sortBy} />
                  <SortHeader label="NISN" sortKey="nisn" sort={sort} onSort={sortBy} />
                  <SortHeader label="Kelas" sortKey="class" sort={sort} onSort={sortBy} />
                  <SortHeader label="Tes" sortKey="test" sort={sort} onSort={sortBy} />
                  {scoreTitle && <SortHeader label={scoreTitle} sortKey="score" sort={sort} onSort={sortBy} align="right" />}
                </tr>
              </thead>
              <tbody>
                {visible.map((row, index) => (
                  <tr key={row.key} className="border-t">
                    <td className="p-3 tabular-nums">{(current - 1) * size + index + 1}</td>
                    <td className="p-3 font-semibold"><PickCell value={row.name} field="name" filters={filters} onPick={pick} /></td>
                    <td className="p-3 tabular-nums">{row.nisn}</td>
                    <td className="p-3"><PickCell value={row.className} field="class" filters={filters} onPick={pick} /></td>
                    <td className="p-3"><PickCell value={row.testName} field="test" filters={filters} onPick={pick} /></td>
                    {scoreTitle && <td className="p-3 text-right font-bold tabular-nums">{row.score === undefined ? "" : formatScore(row.score)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager label={title} total={filtered.length} page={current} pages={pages} size={size} onPage={setPage} onSize={(n) => { setSize(n); setPage(1); }} />
        </>
      )}
    </div>
  );
}

// Ringkasan: warna mengikuti tabel pelaksanaan tes (Susulan biru, Remidi kuning). Belum ditetapkan netral agar tidak tertukar.
function Summary({ susulan, remidi, belum, kkm, onShow }: {
  susulan: FollowUpItem[]; remidi: FollowUpItem[]; belum: number | null; kkm: number | null; onShow: (key: TableKind) => void;
}) {
  const susulanStudents = new Set(susulan.map((r) => r.nisn)).size;
  const remidiStudents = new Set(remidi.map((r) => r.nisn)).size;
  const ready = kkm !== null;
  return (
    <section aria-label="Ringkasan" className="grid gap-3 sm:grid-cols-3">
      <button
        type="button"
        onClick={() => onShow("susulan")}
        className="flex items-start gap-3 rounded-2xl border border-blue-300 bg-blue-50/60 p-4 text-left text-blue-950 transition-shadow hover:shadow-sm dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-100"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-900/70 dark:text-blue-300"><CalendarClock className="size-4" aria-hidden="true" /></span>
        <span>
          <span className="block text-xs font-semibold opacity-80">Akan susulan</span>
          <span className="mt-0.5 block text-xl font-bold tabular-nums">{susulanStudents} siswa</span>
          <span className="mt-0.5 block text-xs opacity-80">{susulan.length} baris, satu per tes</span>
        </span>
      </button>

      <button
        type="button"
        disabled={!ready}
        onClick={() => onShow("remidi")}
        className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-shadow hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:shadow-none ${"border-amber-300 bg-amber-50/60 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100"}`}
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-900/70 dark:text-amber-300"><RotateCcw className="size-4" aria-hidden="true" /></span>
        <span>
          <span className="block text-xs font-semibold opacity-80">Akan remidi</span>
          <span className="mt-0.5 block text-xl font-bold tabular-nums">{ready ? `${remidiStudents} siswa` : "Belum dihitung"}</span>
          <span className="mt-0.5 block text-xs opacity-80">{ready ? `nilai akhir ditetapkan, di bawah KKM ${kkm}` : "isi KKM untuk menghitung"}</span>
        </span>
      </button>

      <div className="flex items-start gap-3 rounded-2xl border border-slate-300 bg-slate-50 p-4 text-slate-900 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-100">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300"><Hourglass className="size-4" aria-hidden="true" /></span>
        <span>
          <span className="block text-xs font-semibold opacity-80">Belum ditetapkan di bawah KKM</span>
          <span className="mt-0.5 block text-xl font-bold tabular-nums">{belum === null ? "Belum dihitung" : `${belum} siswa`}</span>
          <span className="mt-0.5 block text-xs opacity-80">belum masuk remidi sampai nilai akhir ditetapkan</span>
        </span>
      </div>
    </section>
  );
}

export function FollowUpView(props: FollowUpViewProps) {
  const { periodName, periodId, kkm, belum, susulan, remidi } = props;
  const [viewPick, setViewPick] = useState<TableKind>("susulan");
  const remidiReady = kkm !== null;
  // Tanpa KKM, tab Remidi nonaktif dan tampilan kembali ke Susulan.
  const view: TableKind = remidiReady ? viewPick : "susulan";
  const remidiDescription = remidiReady
    ? `Siswa yang akan mengikuti remidi: nilai akhir sudah ditetapkan dan di bawah KKM ${kkm}.`
    : "Isi KKM untuk melihat siswa yang akan remidi.";

  return (
    <div className="space-y-5">
      <Summary
        susulan={susulan}
        remidi={remidi}
        belum={belum}
        kkm={kkm}
        onShow={(key) => setViewPick(key)}
      />

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <div role="group" aria-label="Pilih tabel rekap" className="inline-flex rounded-lg border border-input bg-muted/30 p-0.5">
            {(["susulan", "remidi"] as const).map((key) => {
              const pressed = view === key;
              const disabled = key === "remidi" && !remidiReady;
              const count = key === "susulan" ? `${susulan.length} baris` : `${remidi.length} baris`;
              return (
                <Button
                  key={key}
                  type="button"
                  size="sm"
                  variant={pressed ? "default" : "ghost"}
                  aria-pressed={pressed}
                  disabled={disabled}
                  onClick={() => setViewPick(key)}
                  className="h-8 rounded-md px-2.5 text-xs"
                >
                  {key === "susulan" ? "Susulan" : "Remidi"}{" "}
                  <span className="font-normal opacity-80">· {disabled ? "isi KKM" : count}</span>
                </Button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            Sedang menampilkan tabel: <strong className="text-foreground">{view === "susulan" ? "Susulan" : "Remidi"}</strong>
          </p>
        </div>

        <TablePanel
          kind="susulan"
          title="Susulan"
          description="Siswa yang akan mengikuti susulan: terdaftar di pelaksanaan yang sudah dirilis, belum punya pengerjaan reguler selesai, dan belum punya susulan atau remidi selesai."
          rows={susulan}
          periodName={periodName}
          periodId={periodId}
          kkm={kkm}
          hidden={view !== "susulan"}
        />

        {remidiReady ? (
          <TablePanel
            kind="remidi"
            title="Remidi"
            description={remidiDescription}
            rows={remidi}
            periodName={periodName}
            periodId={periodId}
            kkm={kkm}
            scoreTitle="Nilai akhir"
            hidden={view !== "remidi"}
          />
        ) : (
          <div hidden={view !== "remidi"} className="p-5 text-sm text-muted-foreground">{remidiDescription}</div>
        )}
        {remidiReady && belum !== null && belum > 0 && view === "remidi" && (
          <p className="border-t p-4 text-xs text-amber-700 dark:text-amber-400">
            {belum} siswa di bawah KKM belum ditetapkan nilai akhirnya, sehingga belum masuk daftar remidi.{" "}
            <Link href="/data-tes/nilai-akhir" className="inline-flex items-center gap-0.5 font-semibold underline underline-offset-2">
              Tetapkan di Nilai Akhir <ExternalLink className="size-3" aria-hidden="true" />
            </Link>
          </p>
        )}
      </Card>
    </div>
  );
}
