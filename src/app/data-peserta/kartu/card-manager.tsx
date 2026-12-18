"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  CircleAlert,
  Info,
  Layers,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  Users,
  X,
} from "lucide-react";

import { useBranding } from "@/components/branding-context";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { PARTICIPANT_CARD_BATCH_SIZE } from "@/lib/participant-card-constants.mjs";
import {
  cardSearchParams,
  type CardFilters,
  type CardGroupBy,
  type CardSort,
} from "@/lib/participant-card-filter.mjs";
import type { CardListRow, CardPageData, PreparedCards } from "@/lib/participant-card-types";
import type { PasswordCandidate } from "@/lib/participant-password-types";
import { FormSelect } from "@/components/form-select";
import { FormCheckbox } from "@/components/form-checkbox";

type Selection = { filters: string; candidates: PasswordCandidate[] };
type Preview = { selection: Selection; includePassword: boolean; result: PreparedCards };
type ApiReply = { ok: true; result?: PreparedCards } | { ok: false; error?: string };

const selectClass = "h-9 w-full min-w-0 rounded-lg border border-input bg-background px-2 text-sm";
const inputClass = "h-9 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm";
const genericError = "Kartu belum dapat disiapkan. Periksa koneksi dan sesi, lalu muat ulang daftar.";
const PREVIEW_LIFETIME_MS = 5 * 60_000;

function pageUrl(data: CardPageData, page: number) {
  return `/data-peserta/kartu?${cardSearchParams(data.filters, page, data.activePeriods.length > 1)}`;
}

function wipeVisibleSecrets() {
  // Kosongkan DOM seketika sebelum bfcache/saat halaman disembunyikan.
  document.querySelectorAll("[data-participant-card-secret]").forEach((node) => { node.textContent = ""; });
}

function GroupCheckbox({
  checked,
  indeterminate,
  disabled,
  ariaLabel,
  onChange,
}: {
  checked: boolean;
  indeterminate?: boolean;
  disabled: boolean;
  ariaLabel: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <FormCheckbox
      indeterminate={Boolean(indeterminate)}
      className="size-4 shrink-0 accent-primary"
      aria-label={ariaLabel}
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.target.checked)}
    />
  );
}

function SortIcon({ active, direction }: { active: boolean; direction: "asc" | "desc" | null }) {
  if (!active || !direction) return <ArrowUpDown className="size-3.5 text-muted-foreground/70" aria-hidden="true" />;
  return direction === "asc"
    ? <ArrowUp className="size-3.5 text-primary" aria-hidden="true" />
    : <ArrowDown className="size-3.5 text-primary" aria-hidden="true" />;
}

export function CardManager({ data, canIncludePassword }: { data: CardPageData; canIncludePassword: boolean }) {
  const router = useRouter();
  const branding = useBranding();
  const { filters, selected, rows, activePeriods } = data;
  const [formPeriod, setFormPeriod] = useState(selected?.id ?? "");
  const [formClassIds, setFormClassIds] = useState<string[]>(filters.classIds);
  const [classOpen, setClassOpen] = useState(false);
  const [classSearch, setClassSearch] = useState("");
  const [formStudent, setFormStudent] = useState(filters.student ?? "");
  const [dirty, setDirty] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [includePassword, setIncludePassword] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const previewRef = useRef<Preview | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const validatedPrint = useRef(false);
  const printing = useRef(false);
  const previewDialog = useRef<HTMLDivElement>(null);
  const filterFormRef = useRef<HTMLFormElement>(null);
  const autoApply = useRef(false);

  const selectedRows = rows.filter((row) => row.candidate && chosen.has(row.studentId));
  const selectable = rows.filter((row) => row.candidate);
  const allChosen = selectable.length > 0 && selectedRows.length === selectable.length;
  const someChosen = selectedRows.length > 0 && !allChosen;
  const missingPassword = selectedRows.filter((row) => !row.hasPassword).length;
  const canUsePeriodFilters = Boolean(selected);

  const classMap = useMemo(() => new Map(data.classes.map((item) => [item.id, item])), [data.classes]);
  const unknownClasses = useMemo(
    () => filters.classIds.filter((id) => !classMap.has(id)),
    [filters.classIds, classMap],
  );
  const filteredClasses = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return data.classes;
    return data.classes.filter((item) => item.label.toLowerCase().includes(q));
  }, [data.classes, classSearch]);

  const groupedRows = useMemo(() => {
    const groups: Array<{ classId: string; classLabel: string; rows: CardListRow[] }> = [];
    for (const row of rows) {
      const last = groups[groups.length - 1];
      if (last && last.classId === row.classId) {
        last.rows.push(row);
      } else {
        groups.push({ classId: row.classId, classLabel: row.classLabel, rows: [row] });
      }
    }
    return groups;
  }, [rows]);

  const classButtonText = useMemo(() => {
    if (formClassIds.length === 0) return "Semua kelas";
    const labels = formClassIds.map((id) => classMap.get(id)?.label ?? "Kelas tidak tersedia");
    if (labels.length <= 2) return labels.join(", ");
    return `${labels.length} kelas dipilih`;
  }, [formClassIds, classMap]);

  const invalidatePreview = useCallback((message: string) => {
    generation.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    wipeVisibleSecrets();
    previewRef.current = null;
    validatedPrint.current = false;
    printing.current = false;
    setPreview(null);
    setConfirmOpen(false);
    setIncludePassword(false);
    setPending(false);
    if (message) setNotice(message);
  }, []);

  useEffect(() => {
    function hidden() {
      if (document.visibilityState === "hidden" && !printing.current && (previewRef.current || abortRef.current)) {
        invalidatePreview("Pratinjau ditutup saat halaman disembunyikan. Siapkan kembali jika diperlukan.");
      }
    }
    function pagehide() { invalidatePreview("Pratinjau ditutup saat meninggalkan halaman."); }
    function pageshow(event: PageTransitionEvent) {
      if (event.persisted) {
        setChosen(new Set()); setDirty(true);
        setNotice("Halaman dipulihkan dari riwayat. Muat ulang sebelum memilih atau mencetak lagi.");
      }
    }
    function beforeprint() {
      if (!previewRef.current) return;
      printing.current = true;
      // Ctrl+P melewati pemeriksaan ulang. Hanya tombol cetak pada pratinjau
      // yang mengizinkan kartu keluar ke media cetak.
      if (!validatedPrint.current) previewDialog.current?.setAttribute("data-print-blocked", "true");
    }
    function afterprint() {
      printing.current = false;
      previewDialog.current?.removeAttribute("data-print-blocked");
      if (previewRef.current) invalidatePreview("Dialog cetak ditutup. Pratinjau telah dihapus; siapkan lagi jika ingin mencetak ulang.");
    }
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", pagehide);
    window.addEventListener("pageshow", pageshow);
    window.addEventListener("beforeprint", beforeprint);
    window.addEventListener("afterprint", afterprint);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", pagehide);
      window.removeEventListener("pageshow", pageshow);
      window.removeEventListener("beforeprint", beforeprint);
      window.removeEventListener("afterprint", afterprint);
      generation.current += 1; abortRef.current?.abort(); wipeVisibleSecrets();
    };
  }, [invalidatePreview]);

  useEffect(() => {
    if (!preview) return;
    const timer = window.setTimeout(() => invalidatePreview("Pratinjau kedaluwarsa setelah lima menit. Siapkan kembali agar data diperiksa ulang."), PREVIEW_LIFETIME_MS);
    return () => window.clearTimeout(timer);
  }, [preview, invalidatePreview]);

  // Filter diterapkan otomatis saat kelas atau periode berubah (tombol Terapkan dihapus sesuai pratinjau).
  useEffect(() => {
    if (!autoApply.current) return;
    autoApply.current = false;
    filterFormRef.current?.requestSubmit();
  }, [formClassIds, formPeriod]);
  // Kirim filter lewat router agar posisi scroll tetap (form GET native memuat ulang dari atas).
  function submitFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    new FormData(event.currentTarget).forEach((value, key) => {
      if (typeof value === "string" && value) params.append(key, value);
    });
    const query = params.toString();
    router.replace(`/data-peserta/kartu${query ? `?${query}` : ""}`, { scroll: false });
  }
  function changed() { setDirty(true); setChosen(new Set()); setIncludePassword(false); setError(""); setNotice(""); }
  function changeChoice(ids: string[]) { setChosen(new Set(ids)); setIncludePassword(false); setError(""); setNotice(""); }
  function toggleRow(studentId: string, checked: boolean) {
    const next = new Set(chosen);
    if (checked) next.add(studentId); else next.delete(studentId);
    changeChoice([...next]);
  }
  function toggleClassGroup(groupRows: CardListRow[], checked: boolean) {
    const next = new Set(chosen);
    for (const row of groupRows) {
      if (!row.candidate) continue;
      if (checked) next.add(row.studentId);
      else next.delete(row.studentId);
    }
    changeChoice([...next]);
  }
  function toggleFormClass(classId: string) {
    setFormClassIds((prev) => (prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId]));
    autoApply.current = true;
    changed();
  }
  function selectFilteredClasses() {
    setFormClassIds((prev) => {
      const next = new Set(prev);
      for (const item of filteredClasses) next.add(item.id);
      return [...next];
    });
    autoApply.current = true;
    changed();
  }
  function clearFormClasses() {
    setFormClassIds([]);
    autoApply.current = true;
    changed();
  }
  function navigateView(nextSort: CardSort, nextGroupBy: CardGroupBy) {
    if (dirty || pending) return;
    const nextFilters: CardFilters = { ...filters, sort: nextSort, groupBy: nextGroupBy };
    router.push(`/data-peserta/kartu?${cardSearchParams(nextFilters, 1, activePeriods.length > 1)}`, { scroll: false });
  }

  async function post(selection: Selection, mode: "prepare" | "verify", showPasswords: boolean): Promise<ApiReply | null> {
    const id = ++generation.current;
    const controller = new AbortController(); abortRef.current = controller; setPending(true); setError(""); setNotice("");
    try {
      const response = await fetch("/data-peserta/kartu/siapkan", {
        method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json", "X-NusaCBT-Cards": "1" },
        body: JSON.stringify({ mode, ...selection, includePassword: showPasswords }),
      });
      const result = await response.json() as ApiReply;
      if (generation.current !== id || document.visibilityState !== "visible") return null;
      if (!response.ok || !result.ok) {
        const message = !result.ok && typeof result.error === "string" && result.error.length <= 500 ? result.error : genericError;
        if (mode === "verify") invalidatePreview("");
        setConfirmOpen(false); setError(message);
        return null;
      }
      return result;
    } catch {
      if (generation.current === id && !controller.signal.aborted) {
        if (mode === "verify") invalidatePreview("");
        setConfirmOpen(false); setError(genericError);
      }
      return null;
    } finally {
      if (generation.current === id) { abortRef.current = null; setPending(false); }
    }
  }

  async function prepare(showPasswords: boolean) {
    if (!selected || dirty || pending || !selectedRows.length) return;
    if (showPasswords && !canIncludePassword) { setConfirmOpen(false); setError("Anda tidak memiliki hak akses untuk menyertakan sandi peserta pada kartu."); return; }
    if (showPasswords && missingPassword) { setConfirmOpen(false); setError("Ada peserta terpilih yang belum memiliki sandi. Buat sandi dahulu atau siapkan tanpa sandi."); return; }
    const selection: Selection = { filters: cardSearchParams(filters, 1, true).toString(), candidates: selectedRows.map((row) => row.candidate!) };
    const reply = await post(selection, "prepare", showPasswords);
    if (!reply || !reply.ok || !reply.result) return;
    const result = reply.result;
    if (!Array.isArray(result.cards) || result.cards.length !== selection.candidates.length ||
        result.cards.some((card) => showPasswords ? typeof card.password !== "string" : card.password !== null)) {
      setConfirmOpen(false); setError(genericError); return;
    }
    const next = { selection, includePassword: showPasswords, result };
    previewRef.current = next; setConfirmOpen(false); setPreview(next);
  }

  async function printCards() {
    const current = previewRef.current;
    if (!current || pending) return;
    const reply = await post(current.selection, "verify", false);
    if (!reply || !reply.ok || previewRef.current !== current) return;
    validatedPrint.current = true;
    try { window.print(); }
    catch { invalidatePreview(""); setError("Dialog cetak tidak dapat dibuka. Periksa pengaturan browser dan siapkan kartu kembali."); }
  }

  const renderStudentRow = (row: CardListRow) => (
    <tr key={row.studentId} data-student-row="true" className="border-t border-border hover:bg-muted/20">
      <td className="w-11 px-4 py-3 align-middle">
        <FormCheckbox
          className="size-4 shrink-0 accent-primary"
          aria-label={`Pilih ${row.studentName} NISN ${row.nisn}`}
          checked={chosen.has(row.studentId)}
          disabled={!row.candidate || dirty || pending}
          onChange={(event) => toggleRow(row.studentId, event.target.checked)}
        />
      </td>
      <td className="px-4 py-3 font-semibold text-foreground">{row.studentName}</td>
      <td className="px-4 py-3 tabular-nums text-muted-foreground">{row.nisn}</td>
      <td className="px-4 py-3">{row.classLabel}</td>
      <td className="px-4 py-3 tabular-nums text-muted-foreground">{row.participantNumber ?? "—"}</td>
      <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{row.username ?? "—"}</td>
      <td className="px-4 py-3">
        <Badge variant={row.candidate ? "secondary" : "destructive"}>
          {row.candidate ? (row.hasPassword ? "Sandi tersedia" : "Belum bersandi") : "Belum beridentitas"}
        </Badge>
      </td>
    </tr>
  );

  const nameSortDir = filters.sort === "nama_az" ? "asc" : filters.sort === "nama_za" ? "desc" : null;
  const classSortDir = filters.sort === "kelas_az" ? "asc" : filters.sort === "kelas_za" ? "desc" : null;

  return <div className="space-y-5">
    <Alert className="rounded-2xl"><Info className="size-4" /><AlertTitle>Periode login aktif</AlertTitle>
      <AlertDescription className="text-xs leading-5">{selected ? (activePeriods.length > 1 ? <>Tersedia {activePeriods.length} periode aktif bersamaan. Kartu di bawah memakai akun periode <strong>{selected.name}</strong>; ganti periode melalui filter di bawah bila perlu.</> : <>Kartu memakai akun periode <strong>{selected.name}</strong>. Semua siswa berkelas aktif ditampilkan, termasuk yang belum dijadwalkan.</>) : <>Belum ada periode login aktif. <Link scroll={false} href="/data-peserta/periode" className="font-semibold underline">Aktifkan periode login</Link> sebelum menyiapkan kartu.</>}</AlertDescription></Alert>
    <Card className="gap-0 overflow-visible rounded-[20px] p-5 sm:p-6">
      <h2 className="font-bold">Filter peserta</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Pilih satu atau lebih kelas; filter langsung diterapkan. Pilihan peserta sebelumnya akan dihapus.</p>
      <form ref={filterFormRef} action="/data-peserta/kartu" method="get" onSubmit={submitFilters} onChange={changed} className={`mt-4 grid grid-cols-1 items-end gap-3 sm:grid-cols-2 ${activePeriods.length > 1 ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]" : "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"}`}>
        {formClassIds.map((id) => <input key={id} type="hidden" name="kelas" value={id} />)}
        {filters.sort !== "nama_az" && <input type="hidden" name="urut" value={filters.sort} />}
        {filters.groupBy !== "individu" && <input type="hidden" name="kelompok" value={filters.groupBy} />}
        {activePeriods.length > 1 && (
          <div><label htmlFor="card-period" className="mb-1 block text-xs font-semibold">Periode aktif</label><FormSelect id="card-period" name="periode" value={formPeriod} onChange={(event) => { autoApply.current = true; setFormPeriod(event.target.value); }} className={selectClass}>{activePeriods.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</FormSelect></div>
        )}
        <div>
          <label htmlFor="card-class" className="mb-1 block text-xs font-semibold">Kelas / rombel</label>
          <Popover open={classOpen} onOpenChange={(open) => { setClassOpen(open); if (open) setClassSearch(""); }}>
            <PopoverTrigger asChild>
              <button
                id="card-class"
                type="button"
                disabled={!canUsePeriodFilters}
                aria-expanded={classOpen}
                aria-haspopup="dialog"
                className="flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 text-left text-sm disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="truncate">{classButtonText}</span>
                <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Cari kelas"
                  value={classSearch}
                  onChange={(event) => setClassSearch(event.target.value)}
                  placeholder="Cari kelas..."
                  className="h-9 w-full rounded-md border border-input bg-background pr-3 pl-8 text-sm outline-none focus-visible:border-ring"
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  disabled={!filteredClasses.length}
                  onClick={selectFilteredClasses}
                  className="font-semibold text-primary hover:underline disabled:opacity-40"
                >
                  Pilih semua tampil
                </button>
                <button
                  type="button"
                  disabled={!formClassIds.length}
                  onClick={clearFormClasses}
                  className="text-muted-foreground hover:text-foreground hover:underline disabled:opacity-40"
                >
                  Hapus pilihan ({formClassIds.length})
                </button>
              </div>
              <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
                {unknownClasses.filter((id) => formClassIds.includes(id)).map((id) => (
                  <label key={id} className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm text-amber-700 hover:bg-muted dark:text-amber-300">
                    <span className="flex min-w-0 items-center gap-2">
                      <FormCheckbox className="size-4 accent-primary" checked onChange={() => toggleFormClass(id)} />
                      <span className="truncate">Kelas tidak tersedia ({id})</span>
                    </span>
                  </label>
                ))}
                {filteredClasses.length === 0 ? (
                  <p className="px-2 py-3 text-center text-xs text-muted-foreground">Tidak ada kelas yang cocok.</p>
                ) : filteredClasses.map((item) => (
                  <label key={item.id} className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                    <span className="flex min-w-0 items-center gap-2">
                      <FormCheckbox
                        className="size-4 shrink-0 accent-primary"
                        checked={formClassIds.includes(item.id)}
                        onChange={() => toggleFormClass(item.id)}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.studentCount === "number" && (
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{item.studentCount}</span>
                    )}
                  </label>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        </div>
        <div><label htmlFor="card-student" className="mb-1 block text-xs font-semibold">Nama siswa / NISN / username</label><input id="card-student" name="siswa" value={formStudent} onChange={(event) => setFormStudent(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); filterFormRef.current?.requestSubmit(); } }} maxLength={100} disabled={!canUsePeriodFilters} className={inputClass} placeholder="Cari peserta" /></div>
        <div><Button asChild variant="outline" size="lg" className="rounded-lg"><Link scroll={false} href="/data-peserta/kartu" prefetch={false}><RotateCcw className="size-4" aria-hidden="true" />Reset</Link></Button></div>
      </form>
      {dirty && <p role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">Filter berubah; terapkan sebelum memilih peserta.</p>}
      {formClassIds.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Kelas dipilih:</span>
          {formClassIds.map((id) => (
            <Badge key={id} variant="secondary" className="gap-1 pr-1">
              <span>{classMap.get(id)?.label ?? `Tidak tersedia (${id})`}</span>
              <button
                type="button"
                aria-label={`Hapus kelas ${classMap.get(id)?.label ?? id}`}
                onClick={() => toggleFormClass(id)}
                className="rounded-full p-0.5 hover:bg-muted-foreground/20"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </Badge>
          ))}
        </div>
      )}
    </Card>
    {notice && <Alert role="status" className="rounded-2xl"><Info className="size-4" /><AlertDescription>{notice}</AlertDescription></Alert>}
    {error && <Alert variant="destructive" role="alert" className="rounded-2xl"><CircleAlert className="size-4" /><AlertTitle>Kartu tidak disiapkan</AlertTitle><AlertDescription>{error} <button type="button" className="font-semibold underline" onClick={() => window.location.reload()}>Muat ulang daftar</button>.</AlertDescription></Alert>}
    <noscript><p className="rounded-xl border p-4 text-sm">JavaScript diperlukan untuk memilih peserta, menyiapkan pratinjau, dan mencetak kartu.</p></noscript>
    {selected && <>
      <Card className="gap-0 overflow-hidden rounded-[20px] py-0">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b p-5">
          <div>
            <h2 className="font-bold">Daftar peserta <Badge variant="secondary">{data.total}</Badge></h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">Periode {selected.name}. Hanya siswa dengan identitas dan username dapat dipilih; sandi tidak diperlukan untuk mencetak tanpa sandi.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Pengelompokan daftar peserta" className="inline-flex rounded-lg border border-input bg-muted/30 p-0.5">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={filters.groupBy === "individu"}
                disabled={dirty || pending}
                onClick={() => navigateView(filters.sort, "individu")}
                className={`h-8 rounded-md px-2.5 text-xs inline-flex items-center justify-center leading-none ${filters.groupBy === "individu" ? "bg-foreground text-background hover:bg-foreground/90 hover:text-background" : ""}`}
              >
                <Users className="size-3.5" /> Per individu
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={filters.groupBy === "kelas"}
                disabled={dirty || pending}
                onClick={() => navigateView(filters.sort, "kelas")}
                className={`h-8 rounded-md px-2.5 text-xs inline-flex items-center justify-center leading-none ${filters.groupBy === "kelas" ? "bg-foreground text-background hover:bg-foreground/90 hover:text-background" : ""}`}
              >
                <Layers className="size-3.5" /> Kelompokkan per kelas
              </Button>
            </div>
          </div>
        </div>
        {unknownClasses.length > 0 && <p role="status" className="border-b px-5 py-3 text-xs text-amber-700 dark:text-amber-300">Filter kelas tidak lagi tersedia pada periode ini. Hasil tidak diperluas otomatis; periksa dan terapkan filter lain.</p>}
        {rows.length === 0 ? <div className="p-10 text-center text-sm text-muted-foreground">Tidak ada peserta yang cocok. Periksa kelas dan pencarian.</div> : (
          <div className="overflow-x-auto">
            <table aria-label="Daftar peserta untuk kartu" className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="w-11 px-4 py-3">
                    <GroupCheckbox
                      checked={allChosen}
                      indeterminate={someChosen}
                      disabled={dirty || pending || !selectable.length}
                      ariaLabel="Pilih semua yang beridentitas pada halaman ini"
                      onChange={(checked) => changeChoice(checked ? selectable.map((row) => row.studentId) : [])}
                    />
                  </th>
                  <th scope="col" aria-sort={nameSortDir === "asc" ? "ascending" : nameSortDir === "desc" ? "descending" : "none"} className="px-4 py-3">
                    <button
                      type="button"
                      disabled={dirty || pending}
                      onClick={() => navigateView(filters.sort === "nama_az" ? "nama_za" : "nama_az", filters.groupBy)}
                      className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span>Nama peserta</span>
                      <SortIcon active={nameSortDir !== null} direction={nameSortDir} />
                    </button>
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">NISN</th>
                  <th scope="col" aria-sort={classSortDir === "asc" ? "ascending" : classSortDir === "desc" ? "descending" : "none"} className="px-4 py-3">
                    <button
                      type="button"
                      disabled={dirty || pending}
                      onClick={() => navigateView(filters.sort === "kelas_az" ? "kelas_za" : "kelas_az", filters.groupBy)}
                      className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span>Kelas / rombel</span>
                      <SortIcon active={classSortDir !== null} direction={classSortDir} />
                    </button>
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">No. peserta</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Username</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Status sandi</th>
                </tr>
              </thead>
              <tbody>
                {filters.groupBy === "kelas"
                  ? groupedRows.map((group) => {
                    const groupSelectable = group.rows.filter((row) => row.candidate);
                    const groupChosenCount = groupSelectable.filter((row) => chosen.has(row.studentId)).length;
                    const groupAllChosen = groupSelectable.length > 0 && groupChosenCount === groupSelectable.length;
                    const groupIndeterminate = groupChosenCount > 0 && !groupAllChosen;
                    return (
                      <Fragment key={group.classId}>
                        <tr data-class-group-id={group.classId} className="border-t border-border bg-muted/50">
                          <td colSpan={7} className="px-4 py-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="flex cursor-pointer items-center gap-3 text-sm font-bold text-foreground">
                                <GroupCheckbox
                                  checked={groupAllChosen}
                                  indeterminate={groupIndeterminate}
                                  disabled={dirty || pending || !groupSelectable.length}
                                  ariaLabel={`Pilih kelas ${group.classLabel}`}
                                  onChange={(checked) => toggleClassGroup(group.rows, checked)}
                                />
                                <span>{group.classLabel}</span>
                                <Badge variant="secondary">{group.rows.length} peserta</Badge>
                              </label>
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {groupSelectable.length > 0
                                  ? `${groupChosenCount}/${groupSelectable.length} beridentitas dipilih`
                                  : "Belum ada peserta beridentitas"}
                              </span>
                            </div>
                          </td>
                        </tr>
                        {group.rows.map(renderStudentRow)}
                      </Fragment>
                    );
                  })
                  : rows.map(renderStudentRow)}
              </tbody>
            </table>
          </div>
        )}
        {data.total > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4"><p className="text-xs text-muted-foreground">Menampilkan {(data.page - 1) * PARTICIPANT_CARD_BATCH_SIZE + 1}–{Math.min(data.page * PARTICIPANT_CARD_BATCH_SIZE, data.total)} dari {data.total}. Pilihan tidak dibawa ke halaman lain.</p>
          <div className="flex gap-2">{data.page > 1 ? <Button asChild variant="outline" size="sm"><Link scroll={false} href={pageUrl(data, data.page - 1)} prefetch={false}><ChevronLeft className="size-4" /> Sebelumnya</Link></Button> : <Button disabled variant="outline" size="sm"><ChevronLeft className="size-4" /> Sebelumnya</Button>}
            {data.page < data.pages ? <Button asChild variant="outline" size="sm"><Link scroll={false} href={pageUrl(data, data.page + 1)} prefetch={false}>Berikutnya <ChevronRight className="size-4" /></Link></Button> : <Button disabled variant="outline" size="sm">Berikutnya <ChevronRight className="size-4" /></Button>}</div></div>}
      </Card>
      <Card className="gap-0 rounded-[20px] p-5 sm:p-6"><div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="font-bold">Siapkan kartu</h2><p className="mt-1 text-xs leading-5 text-muted-foreground"><strong>{selectedRows.length}</strong> peserta dipilih pada halaman ini. Maksimal {PARTICIPANT_CARD_BATCH_SIZE} kartu per batch; untuk lebih banyak, cetak halaman berikutnya.</p></div><Button type="button" disabled={dirty || pending || !selectedRows.length || (canIncludePassword && includePassword && missingPassword > 0)} onClick={() => (canIncludePassword && includePassword) ? setConfirmOpen(true) : void prepare(false)} className="rounded-xl">{pending ? <Spinner aria-hidden="true" /> : <Printer className="size-4" />} {pending ? "Menyiapkan..." : "Pratinjau kartu"}</Button></div>
        {canIncludePassword ? (
          <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-sm dark:border-amber-900 dark:bg-amber-950/25"><FormCheckbox className="mt-1 size-4 accent-primary" checked={includePassword} disabled={dirty || pending || !selectedRows.length} onChange={(event) => setIncludePassword(event.target.checked)} /><span><strong>Sertakan sandi pada kartu</strong><span className="mt-1 block text-xs leading-5 text-muted-foreground">Opsional dan awalnya tidak dicentang. Sandi hanya diminta setelah konfirmasi; setiap sandi yang berhasil disiapkan dicatat. Kartu dan PDF yang memuatnya harus dijaga rahasia.</span></span></label>
        ) : (
          <div className="mt-4 rounded-xl border border-border bg-muted/40 p-4 text-xs leading-5 text-muted-foreground">
            <strong>Cetak kartu tanpa sandi</strong>: akun Anda tidak memiliki hak akses <em>Sandi Peserta</em>, sehingga kartu disiapkan tanpa menampilkan sandi peserta.
          </div>
        )}
        {canIncludePassword && missingPassword > 0 && <p role="status" className="mt-3 text-xs leading-5 text-amber-700 dark:text-amber-300">{missingPassword} peserta terpilih belum bersandi. Anda dapat mencetak tanpa sandi atau membuatnya di <Link scroll={false} href="/data-peserta/akun" className="font-semibold underline">Akun Peserta</Link>, lalu muat ulang.</p>}
        <p className="mt-3 text-xs leading-5 text-muted-foreground">Data diperiksa kembali sebelum dialog cetak. Gunakan tombol cetak pada pratinjau, bukan Ctrl+P. Perubahan setelah pemeriksaan tetap dapat membuat hasil usang.</p>
      </Card>
    </>}
    <Dialog open={confirmOpen} onOpenChange={(open) => { if (!pending) setConfirmOpen(open); }}>
      <DialogContent className="rounded-2xl sm:max-w-lg" showCloseButton={!pending} onEscapeKeyDown={(event) => { if (pending) event.preventDefault(); }} onInteractOutside={(event) => { if (pending) event.preventDefault(); }}>
        <DialogHeader><DialogTitle>Tampilkan sandi pada kartu?</DialogTitle><DialogDescription>Anda akan menyiapkan sandi untuk <strong className="text-foreground">{selectedRows.length} peserta</strong> pada periode <strong className="text-foreground">{selected?.name}</strong>.</DialogDescription></DialogHeader>
        <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"><ShieldAlert className="size-4" /><AlertTitle>Informasi rahasia</AlertTitle><AlertDescription>Setiap pengungkapan berhasil disiapkan dicatat, termasuk bila dialog cetak dibatalkan. Pastikan layar, printer, antrean cetak, dan PDF hanya diakses pihak berwenang.</AlertDescription></Alert>
        <DialogFooter><Button type="button" variant="outline" disabled={pending} onClick={() => setConfirmOpen(false)}>Batal</Button><Button type="button" disabled={pending || missingPassword > 0} onClick={() => void prepare(true)}>{pending && <Spinner aria-hidden="true" />}{pending ? "Menyiapkan..." : "Ya, tampilkan sandi"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    {preview && <DialogPrimitive.Root open onOpenChange={(open) => { if (!open && !pending) invalidatePreview("Pratinjau ditutup dan dihapus dari halaman."); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="participant-card-preview-overlay" />
        <DialogPrimitive.Content ref={previewDialog} className="participant-card-preview-dialog" onEscapeKeyDown={(event) => { if (pending) event.preventDefault(); }} onInteractOutside={(event) => { if (pending) event.preventDefault(); }}>
          <div className="participant-card-preview-toolbar"><div><DialogPrimitive.Title>Pratinjau {preview.result.cards.length} kartu peserta</DialogPrimitive.Title><DialogPrimitive.Description>Disiapkan {preview.result.preparedAt.replace("T", " ").replace(/\.\d{3}Z$/, " UTC")}. {preview.includePassword ? "Sandi terlihat dan bersifat rahasia. " : "Sandi tidak disertakan. "}Pilih A4; gunakan Simpan sebagai PDF bila diperlukan. Pratinjau ditutup setelah dialog cetak atau lima menit.</DialogPrimitive.Description></div>
            <div className="participant-card-preview-actions"><Button type="button" variant="outline" disabled={pending} onClick={() => invalidatePreview("Pratinjau ditutup dan dihapus dari halaman.")}>Tutup</Button><Button type="button" disabled={pending} onClick={() => void printCards()}><Printer className="size-4" /> {pending ? "Memeriksa..." : "Cetak / Simpan PDF"}</Button></div></div>
          <div className="participant-card-sheet-scroll"><p className="participant-card-print-blocked">Gunakan tombol Cetak / Simpan PDF pada pratinjau agar data peserta diperiksa kembali sebelum dicetak.</p><div className="participant-card-print-grid">{preview.result.cards.map((card, index) => <article className="participant-card-paper" data-testid="participant-card" key={`${card.nisn}-${index}`}>
            <header className="participant-card-paper-head">
              <div className="participant-card-paper-brand-wrap">
                {branding.hasLogo && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={`/api/branding/logo?v=${branding.revision}`} alt={`Logo ${branding.schoolName || branding.appName}`} className="participant-card-paper-logo" />
                )}
                <div className="participant-card-paper-brand">
                  {branding.schoolName || branding.appName}
                  <small>{branding.schoolName ? `${branding.appName} · ${(branding.appDescription || "Platform ujian sekolah").toUpperCase()}` : (branding.appDescription || "PLATFORM UJIAN SEKOLAH").toUpperCase()}</small>
                </div>
              </div>
              <div className="participant-card-paper-label">Kartu<br />peserta</div>
            </header>
            <h3 dir="auto" className="participant-card-paper-name">{card.studentName}</h3>
            <dl className="participant-card-paper-data"><dt>Periode</dt><dd dir="auto">{preview.result.periodName}</dd><dt>NISN</dt><dd>{card.nisn}</dd><dt>Kelas</dt><dd dir="auto">{card.classLabel}</dd><dt>No. peserta</dt><dd>{card.participantNumber}</dd></dl>
            <div className="participant-card-paper-login"><div><span>USERNAME</span><strong dir="ltr">{card.username}</strong></div><div><span>SANDI</span>{preview.includePassword ? <strong dir="auto" data-participant-card-secret>{card.password}</strong> : <strong>Tidak disertakan</strong>}</div></div>
            <p className="participant-card-paper-footer">Gunakan alamat login yang diberikan sekolah. Jaga kerahasiaan akun ini.</p>
          </article>)}</div></div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>}
  </div>;
}
