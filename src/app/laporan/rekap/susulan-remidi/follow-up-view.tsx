"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ExternalLink, Search, X } from "lucide-react";

import { ExcelExportDialog } from "@/components/excel-export-dialog";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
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

export type FollowUpViewProps = {
  periodName: string;
  periodId: string;
  tests: Array<{ id: string; name: string; method: "highest" | "average" }>;
  kkm: number | null;
  belum: number | null;
  susulan: FollowUpItem[];
  remidi: FollowUpItem[];
};

const methodName = (m: "highest" | "average") => (m === "highest" ? "Tertinggi" : "Rata-rata");

function exportUrl(base: string, kind: "susulan" | "remidi", periodId: string, kkm: number | null, filters: FollowUpFilter[], query: string) {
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

function StudentTable({ label, rows, filters, active, onPick, sort, onSort, scoreTitle }: {
  label: string; rows: FollowUpItem[]; filters: FollowUpFilter[]; active: boolean;
  onPick: (f: Field, v: string) => void; sort: SortState; onSort: (k: SortKey) => void; scoreTitle?: string;
}) {
  if (!rows.length) {
    return <p className="p-4 text-sm text-muted-foreground">{active ? "Tidak ada siswa yang cocok dengan pencarian atau filter." : "Tidak ada siswa."}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table aria-label={label} className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="p-3 text-left">No</th>
            <SortHeader label="Nama" sortKey="name" sort={sort} onSort={onSort} />
            <SortHeader label="NISN" sortKey="nisn" sort={sort} onSort={onSort} />
            <SortHeader label="Kelas" sortKey="class" sort={sort} onSort={onSort} />
            <SortHeader label="Tes" sortKey="test" sort={sort} onSort={onSort} />
            {scoreTitle && <SortHeader label={scoreTitle} sortKey="score" sort={sort} onSort={onSort} align="right" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.key} className="border-t">
              <td className="p-3 tabular-nums">{index + 1}</td>
              <td className="p-3 font-semibold"><PickCell value={row.name} field="name" filters={filters} onPick={onPick} /></td>
              <td className="p-3 tabular-nums">{row.nisn}</td>
              <td className="p-3"><PickCell value={row.className} field="class" filters={filters} onPick={onPick} /></td>
              <td className="p-3"><PickCell value={row.testName} field="test" filters={filters} onPick={onPick} /></td>
              {scoreTitle && <td className="p-3 text-right font-bold tabular-nums">{row.score === undefined ? "" : formatScore(row.score)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function countLabel(shown: number, total: number, active: boolean) {
  return active && shown !== total ? `${shown} dari ${total} siswa` : `${total} siswa`;
}

export function FollowUpView(props: FollowUpViewProps) {
  const { periodName, periodId, tests, kkm, belum, susulan, remidi } = props;
  const [susFilters, setSusFilters] = useState<FollowUpFilter[]>([]);
  const [remFilters, setRemFilters] = useState<FollowUpFilter[]>([]);
  const [susQuery, setSusQuery] = useState("");
  const [remQuery, setRemQuery] = useState("");
  const [susSort, setSusSort] = useState<SortState>(null);
  const [remSort, setRemSort] = useState<SortState>(null);
  const susActive = susFilters.length > 0 || susQuery.trim() !== "";
  const remActive = remFilters.length > 0 || remQuery.trim() !== "";
  const susShown = sortRows(applySearch(applyFilters(susulan, susFilters), susQuery), susSort);
  const remShown = sortRows(applySearch(applyFilters(remidi, remFilters), remQuery), remSort);

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-semibold">{periodName} · {tests.length} tes</p>
        <p className="text-xs text-muted-foreground">
          {tests.map((t) => `${t.name} (${methodName(t.method)})`).join(" · ")}
          {kkm !== null && ` · KKM ${kkm}`}
        </p>
      </div>

      <Card className="gap-0 overflow-hidden rounded-[20px] p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-5">
          <div>
            <h2 className="font-bold">Susulan</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Siswa yang akan mengikuti susulan: terdaftar di pelaksanaan yang sudah dirilis, belum punya pengerjaan reguler selesai, dan belum punya susulan atau remidi selesai.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{countLabel(susShown.length, susulan.length, susActive)}</Badge>
            <ExcelExportDialog
              label="Unduh Excel Susulan"
              size="sm"
              previewUrl={exportUrl("/laporan/rekap/susulan-remidi/pratinjau", "susulan", periodId, kkm, susFilters, susQuery)}
              downloadUrl={exportUrl("/laporan/rekap/susulan-remidi/unduh", "susulan", periodId, kkm, susFilters, susQuery)}
              defaultName={`Susulan - ${periodName}`}
            />
          </div>
        </div>
        <div className="flex flex-col gap-3 border-b p-4">
          <SearchBox label="Susulan" value={susQuery} onChange={setSusQuery} />
          <FilterBar label="Susulan" filters={susFilters} onRemove={(f) => setSusFilters((prev) => removeFilter(prev, f))} />
        </div>
        <StudentTable label="Susulan" rows={susShown} filters={susFilters} active={susActive} sort={susSort}
          onSort={(k) => setSusSort((prev) => nextSort(prev, k))}
          onPick={(f, v) => setSusFilters((prev) => toggleFilter(prev, f, v))} />
      </Card>

      <Card className="gap-0 overflow-hidden rounded-[20px] p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-5">
          <div>
            <h2 className="font-bold">Remidi</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {kkm !== null ? `Siswa yang akan mengikuti remidi: nilai akhir sudah ditetapkan dan di bawah KKM ${kkm}.` : "Isi KKM untuk melihat siswa yang akan remidi."}
            </p>
            {belum !== null && belum > 0 && (
              <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                {belum} siswa di bawah KKM belum ditetapkan nilai akhirnya, sehingga belum masuk daftar remidi.{" "}
                <Link href="/data-tes/monitoring#nilai-akhir" className="inline-flex items-center gap-0.5 font-semibold underline underline-offset-2">
                  Tetapkan di Monitoring <ExternalLink className="size-3" aria-hidden="true" />
                </Link>
              </p>
            )}
          </div>
          {belum !== null && (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{countLabel(remShown.length, remidi.length, remActive)}</Badge>
              <ExcelExportDialog
                label="Unduh Excel Remidi"
                size="sm"
                previewUrl={exportUrl("/laporan/rekap/susulan-remidi/pratinjau", "remidi", periodId, kkm, remFilters, remQuery)}
                downloadUrl={exportUrl("/laporan/rekap/susulan-remidi/unduh", "remidi", periodId, kkm, remFilters, remQuery)}
                defaultName={`Remidi - ${periodName}`}
              />
            </div>
          )}
        </div>
        {belum !== null && (
          <>
            <div className="flex flex-col gap-3 border-b p-4">
              <SearchBox label="Remidi" value={remQuery} onChange={setRemQuery} />
              <FilterBar label="Remidi" filters={remFilters} onRemove={(f) => setRemFilters((prev) => removeFilter(prev, f))} />
            </div>
            <StudentTable label="Remidi" rows={remShown} filters={remFilters} active={remActive} sort={remSort}
              onSort={(k) => setRemSort((prev) => nextSort(prev, k))}
              onPick={(f, v) => setRemFilters((prev) => toggleFilter(prev, f, v))} scoreTitle="Nilai akhir" />
          </>
        )}
      </Card>
    </div>
  );
}
