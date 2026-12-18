"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarClock, ChevronLeft, ChevronRight, ExternalLink, Hourglass, RotateCcw, Search, X } from "lucide-react";

import { ExcelExportDialog } from "@/components/excel-export-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardFooter } from "@/components/ui/card";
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
      <Input
        type="search"
        aria-label={`Cari di tabel ${label}`}
        placeholder="Cari nama, NISN, kelas, atau nama tes"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-full min-w-0 pl-9 text-sm"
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

// Daftar siswa unik (satu baris per siswa) untuk kartu ringkasan dan modal detail.
type StudentSummary = { name: string; nisn: string; className: string; tests: string[]; scores: Array<number | undefined> };
function uniqueStudents(rows: FollowUpItem[]): StudentSummary[] {
  const map = new Map<string, StudentSummary>();
  for (const r of rows) {
    const cur = map.get(r.nisn) ?? { name: r.name, nisn: r.nisn, className: r.className, tests: [], scores: [] };
    cur.tests.push(r.testName);
    cur.scores.push(r.score);
    map.set(r.nisn, cur);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
}

function StudentDialog({ kind, open, onOpenChange, rows, kkm }: {
  kind: TableKind; open: boolean; onOpenChange: (v: boolean) => void; rows: FollowUpItem[]; kkm: number | null;
}) {
  const list = uniqueStudents(rows);
  const isRemidi = kind === "remidi";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{isRemidi ? "Siswa remidi" : "Siswa susulan"} ({list.length})</DialogTitle>
          <DialogDescription>
            {isRemidi
              ? `Nilai akhir di bawah KKM ${kkm ?? "-"}. Angka setelah nama tes adalah nilai akhir.`
              : "Satu baris per siswa. Tes yang perlu diulang ditulis dalam baris yang sama."}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-auto rounded-xl border">
          <table aria-label={isRemidi ? "Daftar siswa remidi" : "Daftar siswa susulan"} className="w-full min-w-[560px] text-left text-sm">
            <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="h-9 px-3 text-left font-medium">No</th>
                <th scope="col" className="h-9 px-3 text-left font-medium">Nama</th>
                <th scope="col" className="h-9 px-3 text-left font-medium">NISN</th>
                <th scope="col" className="h-9 px-3 text-left font-medium">Kelas</th>
                <th scope="col" className="h-9 px-3 text-left font-medium">{isRemidi ? "Tes dan nilai akhir" : "Tes yang diulang"}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((s, i) => (
                <tr key={s.nisn} className="border-t">
                  <td className="px-3 py-2 tabular-nums">{i + 1}</td>
                  <td className="px-3 py-2 font-medium">{s.name}</td>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">{s.nisn}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{s.className}</td>
                  <td className="px-3 py-2">
                    {s.tests.map((t, j) => (
                      <span key={j} className="mr-3 inline-block whitespace-nowrap">
                        {t}{isRemidi && s.scores[j] !== undefined ? <span className="font-semibold tabular-nums"> · {formatScore(s.scores[j] as number)}</span> : null}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="outline">Tutup</Button></DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Ringkasan: Susulan memakai --info, Remidi memakai --warning, Belum ditetapkan netral.
// Kartu memakai Card shadcn (ring, tanpa radius override). Warna hanya di ikon, sesuai design system.
function Summary({ susulan, remidi, belum, kkm, onShow }: {
  susulan: FollowUpItem[]; remidi: FollowUpItem[]; belum: number | null; kkm: number | null; onShow: (key: TableKind) => void;
}) {
  const [detail, setDetail] = useState<TableKind | null>(null);
  const susulanStudents = uniqueStudents(susulan).length;
  const remidiStudents = uniqueStudents(remidi).length;
  const ready = kkm !== null;
  return (
    <section aria-label="Ringkasan" className="grid items-stretch gap-3 sm:grid-cols-3">
      <Card className="h-full gap-0 py-0">
        <button type="button" onClick={() => onShow("susulan")} className="flex flex-1 items-start gap-3 p-4 text-left">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-(--info)/10 text-(--info)"><CalendarClock className="size-4" aria-hidden="true" /></span>
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-muted-foreground">Akan susulan</span>
            <span className="mt-0.5 block text-xl font-semibold tabular-nums">{susulanStudents} siswa</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{susulan.length} baris, satu per tes</span>
          </span>
        </button>
        <CardFooter className="border-t py-3">
          <Button type="button" variant="link" size="sm" onClick={() => setDetail("susulan")} className="h-auto p-0 text-xs">Lihat detail siswa dan tesnya</Button>
        </CardFooter>
      </Card>

      <Card className="h-full gap-0 py-0">
        <button type="button" disabled={!ready} onClick={() => onShow("remidi")} className="flex flex-1 items-start gap-3 p-4 text-left disabled:cursor-not-allowed disabled:opacity-60">
          <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${ready ? "bg-(--warning)/10 text-(--warning)" : "bg-muted text-muted-foreground"}`}><RotateCcw className="size-4" aria-hidden="true" /></span>
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-muted-foreground">Akan remidi</span>
            <span className="mt-0.5 block text-xl font-semibold tabular-nums">{ready ? `${remidiStudents} siswa` : "Belum dihitung"}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{ready ? `nilai akhir ditetapkan, di bawah KKM ${kkm}` : "isi KKM untuk menghitung"}</span>
          </span>
        </button>
        <CardFooter className="border-t py-3">
          <Button type="button" variant="link" size="sm" disabled={!ready} onClick={() => setDetail("remidi")} className="h-auto p-0 text-xs">Lihat detail siswa dan tesnya</Button>
        </CardFooter>
      </Card>

      <Card className="h-full gap-0 py-0">
        <div className="flex flex-1 items-start gap-3 p-4">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><Hourglass className="size-4" aria-hidden="true" /></span>
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-muted-foreground">Belum ditetapkan di bawah KKM</span>
            <span className="mt-0.5 block text-xl font-semibold tabular-nums">{belum === null ? "Belum dihitung" : `${belum} siswa`}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">belum masuk remidi sampai nilai akhir ditetapkan</span>
          </span>
        </div>
        <CardFooter className="border-t py-3">
          <Button asChild variant="link" size="sm" className="h-auto p-0 text-xs"><Link href="/data-tes/nilai-akhir">Tetapkan di Nilai Akhir</Link></Button>
        </CardFooter>
      </Card>

      <StudentDialog kind="susulan" open={detail === "susulan"} onOpenChange={(v) => setDetail(v ? "susulan" : null)} rows={susulan} kkm={kkm} />
      {ready && <StudentDialog kind="remidi" open={detail === "remidi"} onOpenChange={(v) => setDetail(v ? "remidi" : null)} rows={remidi} kkm={kkm} />}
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
                  variant="ghost"
                  aria-pressed={pressed}
                  disabled={disabled}
                  onClick={() => setViewPick(key)}
                  className={`h-8 rounded-md px-2.5 text-xs inline-flex items-center justify-center leading-none ${pressed ? "bg-foreground text-background hover:bg-foreground/90 hover:text-background" : ""}`}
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
