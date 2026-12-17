"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, useTransition, type FormEvent, type KeyboardEvent, Fragment } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, BookOpen, ChevronLeft, ChevronRight, ClipboardList, Eye, Info, Pencil, Plus, Search, Tag, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { ExamTimeline, type TimelineClock, type TimelineItem } from "@/app/data-tes/daftar/exam-timeline";
import { deleteExamTest, saveExamTest } from "@/app/data-tes/daftar/actions";
import { QuestionBankNotice } from "@/app/data-tes/daftar/question-bank-notice";
import { useQuestionBank } from "@/app/data-tes/daftar/use-question-bank";
import { useCanDevCascadeDelete } from "@/components/admin-user-context";
import { DevCascadeDeleteDialog } from "@/components/dev-cascade-delete-dialog";
import { QuestionRichDisplay } from "@/components/question-rich-display";
import { SearchableCombobox } from "@/components/searchable-combobox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  EXAM_TEST_DEFAULT_SORT,
  EXAM_TEST_SORT_OPTIONS,
  EXAM_TEST_SORT_STORAGE_KEY,
  normalizeExamTestSortMode,
  sortExamTests,
  type ExamTestSortMode,
} from "@/lib/exam-test-sort.mjs";
import type { ExamPeriodOption, ExamTest, ExamTimeZone } from "@/lib/exam-test-types";
import { checkExamDateAgainstPeriod, EXAM_TEST_FORM_VERSION, EXAM_TEST_MAX_DURATION, EXAM_TEST_MAX_QUESTIONS, validateExamStart, validateExamTestTags } from "@/lib/exam-test-validation.mjs";
import type { Question, QuestionImageSlot, QuestionTopicOption } from "@/lib/question-types";
import { matchesMultiKeyword } from "@/lib/topic-validation.mjs";
import { FormSelect } from "@/components/form-select";
import { FormDate } from "@/components/form-date";
import { FormTime } from "@/components/form-time";
import { FormCheckbox } from "@/components/form-checkbox";

const SORT_CHANGE_EVENT = "nusacbt-exam-test-sort";
function subscribeSort(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", callback);
  window.addEventListener(SORT_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(SORT_CHANGE_EVENT, callback);
  };
}
function getSortSnapshot(): ExamTestSortMode {
  try {
    return normalizeExamTestSortMode(window.localStorage.getItem(EXAM_TEST_SORT_STORAGE_KEY));
  } catch {
    return EXAM_TEST_DEFAULT_SORT;
  }
}
function getServerSortSnapshot(): ExamTestSortMode {
  return EXAM_TEST_DEFAULT_SORT;
}

const PAGE_SIZE = 10;
// Posisi scroll daftar tes saat membuka Pelaksanaan, dipulihkan saat kembali ke daftar.
const RETURN_SCROLL_KEY = "nusacbt.daftar-tes.return-scroll";
// Jenis pelaksanaan yang dimiliki tes (draf maupun dirilis), dipakai untuk pencarian daftar tes.
function runKindSearchLabels(test: ExamTest): string[] {
  const summary = test.runSummary;
  if (!summary) return [];
  const labels: string[] = [];
  if (summary.regular.draft + summary.regular.published > 0) labels.push("Reguler");
  if (summary.makeup.draft + summary.makeup.published > 0) labels.push("Susulan");
  if (summary.remedial.draft + summary.remedial.published > 0) labels.push("Remidi");
  return labels;
}

// Kata cari daftar tes disimpan per tab agar tetap ada saat masuk pelaksanaan lalu kembali.
const DAFTAR_TES_QUERY_KEY = "nusacbt:daftar-tes:query";
const DAFTAR_TES_QUERY_EVENT = "nusacbt:daftar-tes-query-change";
function subscribeQuery(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(DAFTAR_TES_QUERY_EVENT, callback);
  return () => window.removeEventListener(DAFTAR_TES_QUERY_EVENT, callback);
}
function getQuerySnapshot(): string {
  try {
    return window.sessionStorage.getItem(DAFTAR_TES_QUERY_KEY) ?? "";
  } catch {
    return "";
  }
}
function getServerQuerySnapshot(): string {
  return "";
}

const selectClass = "h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50";
const dialogClass = "max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-4xl";
type Notice = { message: string; reload?: boolean } | null;

const RUN_SUMMARY_KINDS = [
  {
    key: "regular",
    label: "Reguler",
    dot: "bg-primary",
    published: "border-border bg-accent text-accent-foreground",
    draft: "border-border bg-accent text-accent-foreground",
  },
  {
    key: "makeup",
    label: "Susulan",
    dot: "bg-blue-600 dark:bg-blue-400",
    published: "border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-700 dark:bg-blue-950/70 dark:text-blue-100",
    draft: "border-blue-300 bg-blue-50/40 text-blue-800 dark:border-blue-700 dark:bg-blue-950/35 dark:text-blue-200",
  },
  {
    key: "remedial",
    label: "Remidi",
    dot: "bg-amber-600 dark:bg-amber-400",
    published: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/70 dark:text-amber-100",
    draft: "border-amber-300 bg-amber-50/40 text-amber-800 dark:border-amber-700 dark:bg-amber-950/35 dark:text-amber-200",
  },
] as const;

function formatLocal(value: string) {
  return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)} ${value.slice(11, 16)}`;
}
function SubjectChip({ subject }: { subject: { name: string; tags: string[]; count?: number } }) {
  return <span className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800 ring-1 ring-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-200 dark:ring-indigo-800"><BookOpen aria-hidden="true" className="size-3.5 shrink-0" /><span className="break-words">{subject.name}</span>{subject.tags.map((tag) => <Fragment key={tag}>{" "}<span className="rounded-full bg-white/80 px-2 py-px text-[10px] font-semibold ring-1 ring-indigo-200 dark:bg-indigo-900/70 dark:ring-indigo-700">{tag}</span></Fragment>)}{subject.count !== undefined && <span className="font-semibold opacity-75">{" "}· {subject.count} soal</span>}</span>;
}
function randomPick<T>(items: T[], n: number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}

function excerpt(question: Question) {
  const text = question.prompt.replace(/\s+/g, " ").trim();
  return text.length > 150 ? `${text.slice(0, 150)}…` : text || (question.hasPromptImage ? "[Gambar soal]" : "[Isi soal kosong]");
}
function ErrorNotice({ error, onReload }: { error: NonNullable<Notice>; onReload: () => void }) {
  return <Alert variant="destructive" role="alert"><Info className="size-4" /><AlertDescription><span>{error.message}</span>{error.reload && <Button type="button" variant="outline" size="sm" className="mt-3 block" onClick={onReload}>Muat ulang daftar</Button>}</AlertDescription></Alert>;
}
function TestQuestionImage({ question, slot, alt }: { question: Question; slot: QuestionImageSlot; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p role="status" className="mt-2 text-xs text-destructive">Gambar tidak dapat dimuat atau soal telah berubah. Muat ulang daftar.</p>;
  return <Image unoptimized src={`/api/admin/soal/${question.id}/${slot}?versi=${encodeURIComponent(question.revision)}`} width={360} height={220} alt={alt} onError={() => setFailed(true)} className="mt-2 h-auto max-h-44 w-auto max-w-full rounded-lg border border-border object-contain" />;
}
export function QuestionPreview({ question }: { question: Question }) {
  return <div className="mt-3 min-w-0 space-y-3 rounded-xl border border-border bg-background p-3 text-sm">
    <div><p className="mb-1 text-xs font-bold">Isi soal</p><QuestionRichDisplay document={question.promptRich} fallback={question.prompt} imageIndex={question.promptImageIndex}
      image={question.hasPromptImage ? <TestQuestionImage question={question} slot="prompt" alt={`Gambar soal ${question.id}`} /> : null} /></div>
    <div className="space-y-2"><p className="text-xs font-bold">Pilihan dan kunci untuk admin</p>{question.options.map((option) => <div key={option.letter} className="rounded-lg border p-2"><p className="text-xs font-semibold">{option.letter}. {question.correctOption === option.letter && <span className="text-primary">Jawaban benar</span>}</p><QuestionRichDisplay document={option.rich} fallback={option.text} />{option.hasImage && <TestQuestionImage question={question} slot={option.letter} alt={`Gambar pilihan ${option.letter} soal ${question.id}`} />}</div>)}</div>
  </div>;
}

function ExamTestEditor({
  test,
  periods,
  topics,
  defaultTimeZone,
  allExistingTags,
  onClose,
}: {
  test: ExamTest | null;
  periods: ExamPeriodOption[];
  topics: QuestionTopicOption[];
  defaultTimeZone: ExamTimeZone;
  allExistingTags: string[];
  onClose: () => void;
}) {
  const router = useRouter();
  // Pertahankan snapshot yang dilihat ketika dialog dibuka; server tetap
  // memeriksa revisi setiap soal sebelum menyimpan.
  // Bank dimuat saat editor dibuka; snapshot ini tetap dipakai selama editor terbuka.
  const { questions: bank, status: bankStatus, error: bankError, retry: retryBank } = useQuestionBank(true);
  const byId = useMemo(() => new Map(bank.map((question) => [question.id, question])), [bank]);
  const [selected, setSelected] = useState<string[]>(test?.questionIds ?? []);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const [query, setQuery] = useState(""); const [topicId, setTopicId] = useState(""); const [page, setPage] = useState(0); const [previewId, setPreviewId] = useState<string | null>(null);
  const [periodId, setPeriodId] = useState(test?.periodId ?? (periods.find((p) => p.isActive)?.id ?? periods[0]?.id ?? ""));
  const [startLocal, setStartLocal] = useState(test?.startLocal ?? "");
  const [duration, setDuration] = useState(String(test?.durationMinutes ?? 60));
  const [tags, setTags] = useState<string[]>(() => test?.tags ?? []);
  const [tagDraft, setTagDraft] = useState("");
  const [error, setError] = useState<Notice>(null); const [selectionError, setSelectionError] = useState(""); const [pending, startTransition] = useTransition();

  const [jumlah, setJumlah] = useState("");
  const jumlahTerisi = jumlah.trim() !== "";
  const topicOf = (id: string) => byId.get(id)?.topicId;
  const topicSelectedCount = topicId ? selected.filter((id) => topicOf(id) === topicId).length : 0;
  // Urutan tetap dari `selected`; tampilan dikelompokkan per mapel.
  const selectedGroups = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, string[]>();
    for (const id of selected) {
      const tid = byId.get(id)?.topicId ?? "__hilang";
      if (!map.has(tid)) { map.set(tid, []); order.push(tid); }
      map.get(tid)!.push(id);
    }
    return order.map((tid) => {
      const ids = map.get(tid)!;
      return { tid, ids, sample: tid === "__hilang" ? null : byId.get(ids[0]) ?? null };
    });
  }, [selected, byId]);
  const activeTopic = topics.find((topic) => topic.id === topicId) ?? null;

  const topicQuestionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of bank) {
      counts.set(q.topicId, (counts.get(q.topicId) ?? 0) + 1);
    }
    return counts;
  }, [bank]);

  const topicOptions = useMemo(() => topics.map((t) => {
    const count = topicQuestionCounts.get(t.id) ?? t.questionCount ?? 0;
    return {
      value: t.id,
      label: t.name,
      tags: t.tags,
      badge: `${count} soal`,
    };
  }), [topics, topicQuestionCounts]);

  const filtered = bank.filter(
    (question) =>
      (!topicId || question.topicId === topicId) &&
      matchesMultiKeyword(query, [
        question.id,
        question.prompt,
        question.topicName,
        ...(question.topicTags ?? []),
        ...question.options.map((option) => option.text),
      ]),
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)); const currentPage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const start = validateExamStart(startLocal, defaultTimeZone);
  const minutes = /^[1-9]\d{0,4}$/.test(duration) ? Number(duration) : 0;
  const end = start.ok && minutes > 0 && minutes <= EXAM_TEST_MAX_DURATION ? new Date(Date.parse(`${startLocal}:00Z`) + minutes * 60_000).toISOString().slice(0, 16) : null;
  const selectedPeriod = periods.find((p) => p.id === periodId) ?? null;
  const periodDateWarning = startLocal ? checkExamDateAgainstPeriod(startLocal, end, selectedPeriod?.startDate, selectedPeriod?.endDate) : null;
  const unusedTagSuggestions = allExistingTags.filter(
    (suggestion) => !tags.some((existing) => existing.toLowerCase() === suggestion.toLowerCase()),
  ).slice(0, 8);

  function close() { if (!pending) onClose(); }
  function reload() { if (!pending) { onClose(); router.refresh(); } }
  function toggle(id: string) {
    setSelectionError("");
    if (selectedSet.has(id)) { setSelected((current) => current.filter((item) => item !== id)); return; }
    if (selected.length >= EXAM_TEST_MAX_QUESTIONS) { setSelectionError("Maksimal 1000 soal per tes."); return; }
    setSelected((current) => [...current, id]);
  }
  function selectAll() {
    const added = filtered.filter((item) => !selectedSet.has(item.id)).map((item) => item.id);
    if (selected.length + added.length > EXAM_TEST_MAX_QUESTIONS) { setSelectionError("Hasil pencarian melebihi batas 1000 soal per tes. Gunakan filter atau pilih sebagian."); return; }
    setSelectionError(""); setSelected((current) => [...current, ...added]);
  }
  // Acak per mapel: mengganti seluruh soal mapel itu dengan N soal acak dari semua soal mapel tersebut.
  function acakMapel(n: number) {
    const pool = bank.filter((question) => question.topicId === topicId).map((question) => question.id);
    if (n > pool.length) { setSelectionError(`Mapel ini hanya punya ${pool.length} soal.`); return; }
    const others = selected.filter((id) => topicOf(id) !== topicId);
    if (others.length + n > EXAM_TEST_MAX_QUESTIONS) { setSelectionError(`Melebihi batas ${EXAM_TEST_MAX_QUESTIONS} soal per tes.`); return; }
    setSelectionError(""); setSelected([...others, ...randomPick(pool, n)]);
  }
  // Tanpa jumlah: pilih semua hasil. Dengan jumlah: acak per mapel yang difilter.
  function pilihHasil() {
    const raw = jumlah.trim();
    if (raw !== "") {
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1) { setSelectionError("Jumlah soal acak harus bilangan bulat minimal 1."); return; }
      if (!topicId) { setSelectionError("Pilih mata pelajaran dulu untuk acak."); return; }
      acakMapel(n);
      return;
    }
    selectAll();
  }
  function lepasMapel(tid: string) { setSelected((current) => current.filter((id) => topicOf(id) !== tid)); setSelectionError(""); }
  // Naik/turun hanya di dalam mapel yang sama.
  function moveInGroup(id: string, direction: -1 | 1) {
    setSelected((current) => {
      const tid = topicOf(id);
      const positions = current.reduce<number[]>((acc, item, index) => (topicOf(item) === tid ? [...acc, index] : acc), []);
      const at = current.indexOf(id);
      const k = positions.indexOf(at);
      const target = positions[k + direction];
      if (k < 0 || target === undefined) return current;
      const next = [...current];
      [next[at], next[target]] = [next[target], next[at]];
      return next;
    });
  }
  function addDraftTags(rawText: string) {
    const merged = validateExamTestTags([...tags, ...rawText.split(",")]);
    if (!merged.ok) {
      setError({ message: merged.error });
      return false;
    }
    setTags(merged.value);
    setTagDraft("");
    setError(null);
    return true;
  }
  function handleTagKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      if (tagDraft.trim()) addDraftTags(tagDraft);
    } else if (event.key === "Backspace" && !tagDraft && tags.length > 0) {
      setTags((current) => current.slice(0, -1));
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const pendingTagText = tagDraft.trim();
    const combinedTags = pendingTagText ? validateExamTestTags([...tags, ...pendingTagText.split(",")]) : validateExamTestTags(tags);
    if (!combinedTags.ok) {
      setError({ message: combinedTags.error });
      return;
    }
    const data = new FormData(event.currentTarget);
    data.set("formVersion", EXAM_TEST_FORM_VERSION);
    data.set("timeZone", defaultTimeZone);
    data.set("tags", combinedTags.value.join(", "));
    if (test) { data.set("id", test.id); data.set("revision", test.revision); }
    for (const id of selected) {
      const question = byId.get(id);
      if (!question) { setError({ message: "Daftar soal tidak lengkap. Muat ulang halaman sebelum menyimpan.", reload: true }); return; }
      data.append("questionIds", id); data.append("questionRevisions", question.revision);
    }
    setError(null);
    startTransition(async () => {
      try {
        const result = await saveExamTest(data);
        if (!result.ok) { setError({ message: result.error, reload: result.reload }); return; }
        onClose(); toast.success(result.message); router.refresh();
      } catch { setError({ message: "Hasil penyimpanan belum dapat dipastikan. Periksa sesi dan koneksi, lalu muat ulang daftar sebelum mencoba lagi.", reload: true }); }
    });
  }

  return <Dialog open onOpenChange={(next) => { if (!next) close(); }}>
    <DialogContent className={dialogClass} showCloseButton={!pending} onEscapeKeyDown={(event) => { if (pending) event.preventDefault(); }} onInteractOutside={(event) => { if (pending) event.preventDefault(); }}>
      <DialogHeader><DialogTitle className="text-lg font-bold">{test ? "Ubah rancangan tes" : "Tambah rancangan tes"}</DialogTitle><DialogDescription>Data baru tersimpan setelah tombol Simpan berhasil. Tarik rilis seluruh pelaksanaan sebelum mengubah rancangan. Peserta belum dapat mengerjakan tes pada tahap ini.</DialogDescription></DialogHeader>
      <form onSubmit={submit} className="space-y-5 pt-1">
        <input type="hidden" name="timeZone" value={defaultTimeZone} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2"><label htmlFor="test-name" className="text-sm font-semibold">Nama tes <span className="text-destructive">*</span></label><Input id="test-name" name="name" maxLength={200} defaultValue={test?.name ?? ""} required disabled={pending} placeholder="Contoh: Matematika Semester Ganjil" className="h-11 rounded-xl" /></div>
          <div className="space-y-2"><label htmlFor="test-period" className="text-sm font-semibold">Periode ujian <span className="text-destructive">*</span></label><FormSelect id="test-period" name="periodId" value={periodId} onChange={(event) => setPeriodId(event.target.value)} required disabled={pending} className={selectClass}><option value="">Pilih periode</option>{periods.map((period) => <option key={period.id} value={period.id}>{period.name} ({period.startDate}{period.endDate ? ` – ${period.endDate}` : " dan seterusnya"})</option>)}</FormSelect></div>
          <div className="space-y-2"><span className="block text-sm font-semibold">Zona waktu</span><div className="flex h-11 items-center rounded-xl border border-input bg-muted/40 px-3 text-sm font-medium text-muted-foreground">{defaultTimeZone} · mengikuti Pengaturan Aplikasi</div></div>
          <div className="space-y-2"><label htmlFor="test-start" className="text-sm font-semibold">Tanggal dan waktu mulai <span className="text-destructive">*</span></label><div className="flex gap-2"><FormDate id="test-start" aria-label="Tanggal mulai" min="2000-01-01" max="2100-12-31" value={startLocal.slice(0, 10)} disabled={pending} onChange={(event) => setStartLocal(`${event.target.value}T${startLocal.slice(11, 16) || "00:00"}`)} className="h-11 min-w-0 flex-1 rounded-xl" /><FormTime id="test-start-time" aria-label="Waktu mulai" value={startLocal.slice(11, 16)} onChange={(event) => setStartLocal(`${startLocal.slice(0, 10)}T${event.target.value}`)} disabled={pending} className="w-32" /><input type="hidden" name="startLocal" value={startLocal} /></div></div>
          <div className="space-y-2"><label htmlFor="test-duration" className="text-sm font-semibold">Durasi (menit) <span className="text-destructive">*</span></label><Input id="test-duration" name="durationMinutes" type="number" min={1} max={EXAM_TEST_MAX_DURATION} step={1} value={duration} onChange={(event) => setDuration(event.target.value)} required disabled={pending} className="h-11 rounded-xl" /></div>
        </div>
        {periodDateWarning && (
          <Alert role="status" className="rounded-xl border-amber-300 bg-amber-50/80 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
            <AlertTriangle className="size-4 text-amber-700 dark:text-amber-300" />
            <AlertTitle className="text-xs font-bold">Tanggal di luar rentang periode (peringatan)</AlertTitle>
            <AlertDescription className="text-xs leading-5">{periodDateWarning}</AlertDescription>
          </Alert>
        )}
        <p className="rounded-xl bg-muted/50 p-3 text-xs leading-5 text-muted-foreground">Ini adalah jadwal dasar rancangan; waktu tiap sesi diatur pada Pelaksanaan. Waktu memakai zona sekolah ({defaultTimeZone}), bukan zona browser. Akhir terjadwal = mulai + durasi.{end && <> Perkiraan akhir: <strong className="text-foreground">{formatLocal(end)} {defaultTimeZone}</strong>.</>} Peserta yang masuk terlambat hanya mendapat sisa waktu hingga akhir terjadwal.</p>

        <div className="space-y-2 rounded-xl border border-border p-4">
          <label htmlFor="test-tag-input" className="flex items-center gap-1.5 text-sm font-bold">
            <Tag className="size-3.5 text-primary" /> Tag tes (opsional)
          </label>
          <div className="flex gap-2">
            <Input
              id="test-tag-input"
              value={tagDraft}
              onChange={(event) => setTagDraft(event.target.value)}
              onKeyDown={handleTagKeyDown}
              maxLength={60}
              disabled={pending || tags.length >= 10}
              placeholder="Ketik tag lalu tekan Enter (misal: Kelas X, UTS)"
              className="h-10 rounded-xl"
            />
            <Button
              type="button"
              variant="outline"
              disabled={pending || !tagDraft.trim() || tags.length >= 10}
              onClick={() => addDraftTags(tagDraft)}
              className="h-10 shrink-0 rounded-xl"
            >
              Tambah tag
            </Button>
          </div>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1" aria-label="Tag tes terpilih">
              {tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="gap-1 rounded-full py-1 pl-2.5 pr-1.5 text-xs">
                  <span>{tag}</span>
                  <button
                    type="button"
                    disabled={pending}
                    aria-label={`Hapus tag ${tag}`}
                    onClick={() => setTags((current) => current.filter((item) => item !== tag))}
                    className="rounded-full p-0.5 hover:bg-muted"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
          {unusedTagSuggestions.length > 0 && (
            <div className="space-y-1 pt-1">
              <p className="text-[11px] text-muted-foreground">Klik tag tes yang sudah ada:</p>
              <div className="flex flex-wrap gap-1.5">
                {unusedTagSuggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    disabled={pending || tags.length >= 10}
                    onClick={() => addDraftTags(suggestion)}
                    className="rounded-full border border-dashed border-border px-2.5 py-0.5 text-[11px] text-muted-foreground transition hover:border-primary hover:text-primary"
                  >
                    + {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="text-[11px] leading-5 text-muted-foreground">Tag diurutkan otomatis secara alfabet dan memudahkan pencarian tes di monitoring maupun rekap. Maksimal 10 tag (30 karakter/tag).</p>
        </div>

        <fieldset disabled={pending} className="space-y-2 rounded-xl border border-border p-4"><legend className="px-1 text-sm font-bold">Pengaturan acak</legend><label className="flex items-center gap-2 text-sm"><FormCheckbox name="shuffleQuestions" value="1" defaultChecked={test?.shuffleQuestions ?? false} className="size-4 accent-primary" /> Acak urutan soal</label><label className="flex items-center gap-2 text-sm"><FormCheckbox name="shuffleOptions" value="1" defaultChecked={test?.shuffleOptions ?? false} className="size-4 accent-primary" /> Acak urutan pilihan jawaban</label><p className="text-xs leading-5 text-muted-foreground">Urutan diacak saat mulai sesuai pengaturan ini dan tetap untuk pengerjaan yang sama.</p></fieldset>
        <fieldset disabled={pending} className="space-y-3 rounded-xl border border-border p-4"><legend className="px-1 text-sm font-bold">Pilih soal dari bank</legend>
          <p className="text-xs leading-5 text-muted-foreground">Boleh kosong saat menyusun rancangan. Pilih maksimal 1000 soal. Saat acak soal tidak aktif, urutan mengikuti daftar soal terpilih di bawah. Perubahan isi soal di bank akan terlihat pada rancangan ini.</p>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm dark:border-indigo-800 dark:bg-indigo-950/50" aria-label="Mata pelajaran yang difilter"><BookOpen aria-hidden="true" className="size-4 shrink-0 text-indigo-700 dark:text-indigo-300" /><span className="font-semibold text-indigo-900 dark:text-indigo-100">Mata pelajaran yang difilter:</span>{activeTopic ? <SubjectChip subject={{ name: activeTopic.name, tags: activeTopic.tags ?? [] }} /> : <span className="rounded-full bg-indigo-600 px-3 py-0.5 text-xs font-bold text-white">Semua mata pelajaran</span>}</div>
          <div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1"><label htmlFor="test-question-search" className="text-xs font-semibold">Cari soal bank</label><Input id="test-question-search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); setPreviewId(null); }} placeholder="Cari nama, tag, atau isi soal (multi kata)" className="h-10" /></div><div className="space-y-1"><label htmlFor="test-topic" className="text-xs font-semibold">Filter mata pelajaran</label><SearchableCombobox id="test-topic" options={topicOptions} value={topicId} onChange={(nextValue) => { setTopicId(nextValue); setPage(0); setPreviewId(null); }} placeholder={`Semua mata pelajaran (${bank.length} soal)`} searchPlaceholder="Cari nama atau tag (mis. matematika kelas x)..." emptyOptionLabel={`Semua mata pelajaran (${bank.length} soal)`} disabled={pending} /></div></div>
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted-foreground">Dipilih {selected.length} dari {bank.length} soal bank</p><div className="flex flex-wrap items-center gap-2"><Input type="number" min={1} inputMode="numeric" aria-label="Jumlah soal acak dari mapel" placeholder="Jumlah" value={jumlah} onChange={(event) => setJumlah(event.target.value)} className="h-9 w-24" /><Button type="button" variant="outline" size="sm" onClick={pilihHasil} disabled={!filtered.length || (jumlahTerisi && !topicId)}>{jumlahTerisi ? (topicSelectedCount ? `Acak ulang ${jumlah.trim()} dari mapel ini` : `Acak ${jumlah.trim()} dari mapel ini`) : "Pilih semua hasil"}</Button></div></div>
          {jumlahTerisi && !topicId && <p className="text-xs text-muted-foreground">Pilih mata pelajaran dulu. Acak berjalan per mapel dan mengabaikan kotak pencarian.</p>}
          {selectionError && <p role="alert" className="text-xs text-destructive">{selectionError}</p>}
          {bankStatus!=="ready" ? <QuestionBankNotice status={bankStatus} error={bankError} onRetry={retryBank} /> : !bank.length ? <p className="rounded-xl bg-muted/50 p-3 text-xs">Belum ada soal. <Link href="/data-modul/soal" className="font-semibold text-primary underline">Buka Bank Soal</Link>.</p> : !filtered.length ? <p className="rounded-xl bg-muted/50 p-3 text-xs">Tidak ada soal yang cocok dengan filter.</p> : <ul aria-label="Hasil soal bank" className="divide-y divide-border rounded-xl border border-border">{visible.map((question, idx) => <li key={question.id} className="min-w-0 p-3"><div className="flex items-start gap-2"><label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2"><input type="checkbox" aria-label={`Pilih soal ${question.id}`} checked={selectedSet.has(question.id)} onChange={() => toggle(question.id)} className="mt-0.5 size-4 shrink-0 accent-primary" /><span className="min-w-0 text-xs leading-5"><span className="font-bold">{currentPage * PAGE_SIZE + idx + 1}. {question.topicName}</span>{(question.topicTags ?? []).length > 0 && <span className="ml-1.5 inline-flex flex-wrap gap-1 align-middle">{(question.topicTags ?? []).map((tag) => <Badge key={tag} variant="outline" className="px-1.5 py-0 text-[10px] font-medium">{tag}</Badge>)}</span>}<span className="block break-words text-muted-foreground">{excerpt(question)}</span></span></label><Button type="button" variant="ghost" size="sm" aria-label={`Lihat isi soal ${question.id}`} aria-expanded={previewId === question.id} onClick={() => setPreviewId(previewId === question.id ? null : question.id)}><Eye className="size-4" /> Lihat</Button></div>{previewId === question.id && <QuestionPreview key={question.id} question={question} />}</li>)}</ul>}
          {filtered.length > PAGE_SIZE && <div className="flex items-center justify-between gap-2 text-xs"><span>Halaman {currentPage + 1} dari {pageCount}</span><div className="flex gap-2"><Button type="button" variant="outline" size="sm" disabled={currentPage === 0} onClick={() => { setPage(currentPage - 1); setPreviewId(null); }}><ChevronLeft className="size-4" /> Sebelumnya</Button><Button type="button" variant="outline" size="sm" disabled={currentPage + 1 >= pageCount} onClick={() => { setPage(currentPage + 1); setPreviewId(null); }}>Berikutnya <ChevronRight className="size-4" /></Button></div></div>}
          <div className="space-y-3 border-t border-border pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="text-sm font-bold">Soal dalam tes ({selected.length})</p>
                <p className="text-xs text-muted-foreground">Urutan per mapel mengikuti Pengaturan acak di atas.</p>
              </div>
              <Button type="button" variant="ghost" size="sm" disabled={!selected.length} onClick={() => { setSelected([]); setSelectionError(""); }}>Lepas semua</Button>
            </div>
            {!selectedGroups.length ? <p className="text-xs text-muted-foreground">Belum ada soal terpilih.</p> : selectedGroups.map((group) => (
              <div key={group.tid} className="space-y-2 rounded-xl border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {group.sample ? <SubjectChip subject={{ name: group.sample.topicName, tags: group.sample.topicTags ?? [], count: group.ids.length }} /> : <span className="text-xs font-semibold text-destructive">Soal tidak ditemukan; muat ulang daftar.</span>}
                  <Button type="button" variant="ghost" size="sm" onClick={() => lepasMapel(group.tid)}>Lepas mapel ini</Button>
                </div>
                <ol aria-label={`Urutan soal ${[group.sample?.topicName ?? "tidak ditemukan", ...(group.sample?.topicTags ?? [])].join(" ")}`} className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {group.ids.map((id, index) => (
                    <li key={id} className="flex min-w-0 items-center gap-1 rounded-lg bg-muted/40 p-2 text-xs">
                      <span className="min-w-0 flex-1 break-words">{index + 1}. {byId.has(id) ? excerpt(byId.get(id)!) : "Soal tidak ditemukan; muat ulang daftar."}</span>
                      <Button type="button" variant="ghost" size="icon-sm" disabled={index === 0} aria-label={`Naikkan soal ${id}`} onClick={() => moveInGroup(id, -1)}><ArrowUp className="size-4" /></Button>
                      <Button type="button" variant="ghost" size="icon-sm" disabled={index === group.ids.length - 1} aria-label={`Turunkan soal ${id}`} onClick={() => moveInGroup(id, 1)}><ArrowDown className="size-4" /></Button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Lepas soal ${id}`} onClick={() => toggle(id)}><X className="size-4" /></Button>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </fieldset>
        {error && <ErrorNotice error={error} onReload={reload} />}
        <DialogFooter className="-mx-4 -mb-4 rounded-b-2xl"><Button type="button" variant="outline" disabled={pending} onClick={close}>Batal</Button><Button type="submit" disabled={pending}>{pending ? <><Spinner aria-hidden="true" /> Menyimpan...</> : "Simpan rancangan"}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function DeleteTestDialog({ test, onClose, onRequestCascade }: { test: ExamTest; onClose: () => void; onRequestCascade: (test: ExamTest) => void }) {
  const router = useRouter();
  const canDevCascade = useCanDevCascadeDelete();
  const [error, setError] = useState<Notice>(null); const [pending, startTransition] = useTransition();
  function close() { if (!pending) onClose(); }
  function reload() { close(); router.refresh(); }
  function remove() {
    const data = new FormData(); data.set("id", test.id); data.set("revision", test.revision); setError(null);
    startTransition(async () => {
      try { const result = await deleteExamTest(data); if (!result.ok) { setError({ message: result.error, reload: result.reload }); return; } onClose(); toast.success(result.message); router.refresh(); }
      catch { setError({ message: "Hasil penghapusan belum dapat dipastikan. Periksa sesi dan koneksi, lalu muat ulang daftar sebelum mencoba lagi.", reload: true }); }
    });
  }
  return <Dialog open onOpenChange={(next) => { if (!next) close(); }}><DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-md" showCloseButton={!pending} onEscapeKeyDown={(event) => { if (pending) event.preventDefault(); }} onInteractOutside={(event) => { if (pending) event.preventDefault(); }}>
    <DialogHeader><DialogTitle>Hapus rancangan tes?</DialogTitle><DialogDescription>Rancangan <strong className="break-words text-foreground">{test.name}</strong> dan daftar pilihannya akan dihapus permanen. Jika masih memiliki pelaksanaan, tarik rilis dan hapus seluruh pelaksanaan terlebih dahulu. Soal pada bank tidak dihapus. Token khusus tes ini menjadi tidak berlaku; riwayat metadatanya tetap ada. Token global tidak berubah.</DialogDescription></DialogHeader>
    {error && <ErrorNotice error={error} onReload={reload} />}
    <DialogFooter className="flex-wrap gap-2">
      <Button type="button" variant="outline" disabled={pending} onClick={close}>Batal</Button>
      {canDevCascade && (
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => {
            onClose();
            onRequestCascade(test);
          }}
          className="border-amber-400 text-amber-800 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-300 dark:hover:bg-amber-950/40"
        >
          Hapus beserta dependensi (Mode Dev)
        </Button>
      )}
      <Button type="button" variant="destructive" disabled={pending} onClick={remove}>{pending ? <><Spinner aria-hidden="true" /> Menghapus...</> : "Ya, hapus rancangan"}</Button>
    </DialogFooter>
  </DialogContent></Dialog>;
}

export function ExamTestManager({
  periods,
  tests,
  topics,
  timeline,
  clock,
  defaultTimeZone = "WIB",
}: {
  periods: ExamPeriodOption[];
  tests: ExamTest[];
  topics: QuestionTopicOption[];
  timeline: TimelineItem[];
  clock: TimelineClock;
  defaultTimeZone?: ExamTimeZone;
}) {
  const query = useSyncExternalStore(subscribeQuery, getQuerySnapshot, getServerQuerySnapshot);
  const [periodId, setPeriodId] = useState(""); const [tagFilter, setTagFilter] = useState(""); const [page, setPage] = useState(0);
  function updateQuery(value: string) {
    try {
      window.sessionStorage.setItem(DAFTAR_TES_QUERY_KEY, value);
    } catch { /* Abaikan error penyimpanan browser; pencarian tetap jalan. */ }
    window.dispatchEvent(new Event(DAFTAR_TES_QUERY_EVENT));
    setPage(0);
  }
  const sortMode = useSyncExternalStore(subscribeSort, getSortSnapshot, getServerSortSnapshot);
  const [editorOpen, setEditorOpen] = useState(false); const [editing, setEditing] = useState<ExamTest | null>(null); const [deleting, setDeleting] = useState<ExamTest | null>(null);
  const [cascadeTest, setCascadeTest] = useState<ExamTest | null>(null);

  function changeSort(nextMode: string) {
    const normalized = normalizeExamTestSortMode(nextMode);
    try {
      window.localStorage.setItem(EXAM_TEST_SORT_STORAGE_KEY, normalized);
    } catch { /* Abaikan error penyimpanan browser. */ }
    window.dispatchEvent(new Event(SORT_CHANGE_EVENT));
    setPage(0);
  }

  useEffect(() => {
    const remember = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!link?.getAttribute("href")?.startsWith("/data-tes/daftar/")) return;
      try { window.sessionStorage.setItem(RETURN_SCROLL_KEY, String(window.scrollY)); } catch { /* Abaikan error penyimpanan browser. */ }
    };
    document.addEventListener("click", remember, true);
    return () => document.removeEventListener("click", remember, true);
  }, []);

  useEffect(() => {
    // requestAnimationFrame agar setelah Next.js menggulir halaman baru ke atas.
    const frame = window.requestAnimationFrame(() => {
      let saved: string | null = null;
      try {
        saved = window.sessionStorage.getItem(RETURN_SCROLL_KEY);
        window.sessionStorage.removeItem(RETURN_SCROLL_KEY);
      } catch { /* Abaikan error penyimpanan browser. */ }
      const y = saved === null ? NaN : Number(saved);
      if (Number.isFinite(y) && y > 0) window.scrollTo(0, y);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const allTestTags = useMemo(() => {
    const map = new Map<string, string>();
    for (const test of tests) {
      for (const tag of test.tags ?? []) {
        const key = tag.toLowerCase();
        if (!map.has(key)) map.set(key, tag);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, "id", { sensitivity: "base" }) || a.localeCompare(b));
  }, [tests]);

  const normalizedTag = tagFilter.trim().toLowerCase();
  const filtered = useMemo(() => {
    const matching = tests.filter(
      (test) =>
        (!periodId || test.periodId === periodId) &&
        (!normalizedTag || (test.tags ?? []).some((tag) => tag.toLowerCase() === normalizedTag)) &&
        matchesMultiKeyword(query, [test.name, test.periodName, test.id, ...(test.tags ?? []), ...runKindSearchLabels(test)]),
    );
    return sortExamTests(matching, sortMode);
  }, [tests, periodId, normalizedTag, query, sortMode]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)); const currentPage = Math.min(page, pages - 1); const visible = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  function openEditor(test: ExamTest | null) { setEditing(test); setEditorOpen(true); }
  return <TooltipProvider delayDuration={350}>
    <Alert className="mb-6 max-w-4xl rounded-2xl border-[#e3e6fa] bg-[#f2f3ff] px-4 py-3 text-[#4b5893] dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200"><Info className="size-4" /><AlertTitle className="text-[12px] font-bold">Pengelolaan jadwal &amp; pelaksanaan tes</AlertTitle><AlertDescription className="text-[12px] leading-5">Peserta hanya melihat pelaksanaan yang dirilis untuknya. Atur kelompok sesi per periode, buat pelaksanaan reguler, susulan, atau remidi pada tiap tes, lalu rilis sesuai jadwal.</AlertDescription></Alert>
    {!periods.length && <Alert className="mb-5 rounded-2xl"><Info className="size-4" /><AlertTitle>Periode diperlukan</AlertTitle><AlertDescription>Buat periode terlebih dahulu di <Link href="/data-peserta/periode" className="font-semibold text-primary underline">Periode Ujian</Link>.</AlertDescription></Alert>}
    <ExamTimeline items={timeline} clock={clock} defaultTimeZone={defaultTimeZone} onEditBase={(id) => { const test = tests.find((item) => item.id === id); if (test) openEditor(test); }} />
    <Card className="gap-0 overflow-hidden rounded-[18px] bg-card py-0 ring-1 ring-border shadow-[0_8px_30px_rgba(29,58,46,0.035)]">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border p-5 sm:px-6"><div><div className="flex items-center gap-2.5"><h2 className="text-[15px] font-bold">Rancangan tes</h2><Badge variant="secondary" className="rounded-full text-[10px]">{tests.length} tes</Badge></div><p className="mt-1 text-[12px] text-muted-foreground">Kelola jadwal, susunan soal, dan akses pelaksanaan tiap tes.</p></div><div className="flex flex-wrap gap-2"><Tooltip><TooltipTrigger asChild><Button asChild variant="outline" className="h-10 rounded-xl px-4 font-semibold"><Link href="/data-tes/daftar/sesi">Atur kelompok sesi</Link></Button></TooltipTrigger><TooltipContent sideOffset={6}>Bagi siswa ke kelompok tetap per periode.</TooltipContent></Tooltip><Button onClick={() => openEditor(null)} disabled={!periods.length} className="h-10 rounded-xl px-4 font-semibold"><Plus className="size-4" /> Tambah tes</Button></div></div>
      <div className="space-y-3 border-b border-border p-5 sm:px-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="relative"><Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" /><Input aria-label="Cari tes" value={query} onChange={(event) => updateQuery(event.target.value)} placeholder="Cari nama, tag, periode, atau jenis pelaksanaan" className="h-10 pl-9" /></div>
          <select aria-label="Filter periode tes" value={periodId} onChange={(event) => { setPeriodId(event.target.value); setPage(0); }} className={selectClass}><option value="">Semua periode</option>{periods.map((period) => <option key={period.id} value={period.id}>{period.name}</option>)}</select>
          <div className="relative flex items-center sm:col-span-2 lg:col-span-1">
            <ArrowUpDown className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
            <FormSelect aria-label="Urutkan daftar tes" value={sortMode} onChange={(event) => changeSort(event.target.value)} className={`${selectClass} pl-9`}>
              {EXAM_TEST_SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  Urutkan: {option.label}
                </option>
              ))}
            </FormSelect>
          </div>
        </div>
        {allTestTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Filter tag tes">
            <span className="mr-1 text-[11px] font-semibold text-muted-foreground">Filter tag:</span>
            <button
              type="button"
              onClick={() => { setTagFilter(""); setPage(0); }}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${!tagFilter ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted"}`}
            >
              Semua
            </button>
            {allTestTags.map((tag) => {
              const active = tagFilter.toLowerCase() === tag.toLowerCase();
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => { setTagFilter(active ? "" : tag); setPage(0); }}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted"}`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {!visible.length ? <div className="flex flex-col items-center px-6 py-14 text-center"><span className="flex size-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"><ClipboardList className="size-6" /></span><h3 className="mt-4 text-sm font-bold">{tests.length ? "Tidak ada tes yang cocok" : "Belum ada rancangan tes"}</h3><p className="mt-1.5 max-w-sm text-[12px] leading-6 text-muted-foreground">{tests.length ? "Ubah pencarian atau filter periode." : "Buat rancangan setelah periode ujian tersedia."}</p></div> : <ul aria-label="Daftar rancangan tes" className="divide-y divide-border">{visible.map((test, idx) => {
        const rowNumber = currentPage * PAGE_SIZE + idx + 1;
        const outOfPeriod = checkExamDateAgainstPeriod(test.startLocal, test.endLocal, test.periodStartDate, test.periodEndDate);
        const runSummary = test.runSummary ?? {
          regular: { draft: 0, published: 0 },
          makeup: { draft: 0, published: 0 },
          remedial: { draft: 0, published: 0 },
        };
        const totalRuns =
          runSummary.regular.draft + runSummary.regular.published +
          runSummary.makeup.draft + runSummary.makeup.published +
          runSummary.remedial.draft + runSummary.remedial.published;
        return <li key={test.id} className="flex flex-col gap-4 p-5 sm:px-6 lg:flex-row lg:items-center"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span aria-label={`Nomor tes ${rowNumber}`} className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-lg bg-muted px-1.5 text-xs font-bold tabular-nums text-foreground">{rowNumber}</span><h3 className="break-words text-sm font-bold">{test.name}</h3><Badge variant="outline" className="rounded-full text-[10px]">Rancangan</Badge>{(test.tags ?? []).map((tag) => <Badge key={tag} variant="secondary" className="rounded-full text-[10px] font-medium">{tag}</Badge>)}</div><div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label={`Mata pelajaran tes ${rowNumber}`}>{test.subjects?.length ? test.subjects.map((subject) => <SubjectChip key={subject.topicId} subject={subject} />) : <span className="text-xs font-medium text-muted-foreground">Belum ada soal, jadi mata pelajaran belum tercatat</span>}</div><div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label={`Status pelaksanaan tes ${test.id}`}>{totalRuns === 0 ? <Badge variant="outline" className="rounded-full border-dashed text-[10px] font-medium text-muted-foreground">Belum ada pelaksanaan</Badge> : RUN_SUMMARY_KINDS.flatMap((kindMeta) => {
          const item = runSummary[kindMeta.key];
          const badges = [];
          if (item.published > 0) {
            badges.push(
              <Badge key={`${kindMeta.key}-pub`} variant="outline" className={`rounded-full text-[10px] font-semibold ${kindMeta.published}`}>
                <span aria-hidden="true" className={`size-1.5 rounded-full ${kindMeta.dot}`} />
                {kindMeta.label} · {item.published} dirilis
              </Badge>,
            );
          }
          if (item.draft > 0) {
            badges.push(
              <Badge key={`${kindMeta.key}-draft`} variant="outline" className={`rounded-full border-dashed text-[10px] font-semibold ${kindMeta.draft}`}>
                {kindMeta.label} · {item.draft} draf
              </Badge>,
            );
          }
          return badges;
        })}</div><p className="mt-1.5 break-words text-xs text-muted-foreground">{test.periodName} · {test.questionIds.length} soal</p><p className="mt-1.5 text-xs leading-5 text-muted-foreground">Mulai: <strong className="text-foreground">{formatLocal(test.startLocal)} {defaultTimeZone}</strong> · Akhir: <strong className="text-foreground">{formatLocal(test.endLocal)} {defaultTimeZone}</strong> · {test.durationMinutes} menit</p><p className="mt-1 text-xs leading-5 text-muted-foreground">Acak soal: {test.shuffleQuestions ? "aktif" : "tidak"} · Acak pilihan: {test.shuffleOptions ? "aktif" : "tidak"}</p>{outOfPeriod && <p role="status" className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"><AlertTriangle className="size-3.5 shrink-0" /> {outOfPeriod}</p>}</div><div className="flex flex-wrap shrink-0 gap-2"><Tooltip><TooltipTrigger asChild><Button asChild variant="default" size="sm"><Link href={`/data-tes/daftar/${test.id}`} aria-label={`Pelaksanaan tes ${test.id}`}>Pelaksanaan</Link></Button></TooltipTrigger><TooltipContent sideOffset={6}>Atur jadwal, peserta, dan rilis tes ini.</TooltipContent></Tooltip><Button type="button" variant="outline" size="sm" aria-label={`Ubah tes ${test.id}`} onClick={() => openEditor(test)}><Pencil className="size-3.5" /> Ubah</Button><Button type="button" variant="outline" size="sm" aria-label={`Hapus tes ${test.id}`} onClick={() => setDeleting(test)} className="text-destructive hover:text-destructive"><Trash2 className="size-3.5" /> Hapus</Button></div></li>;
      })}</ul>}
      {filtered.length > PAGE_SIZE && <div className="flex items-center justify-between gap-2 border-t border-border p-5 text-xs sm:px-6"><span>Halaman {currentPage + 1} dari {pages}</span><div className="flex gap-2"><Button type="button" variant="outline" size="sm" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft className="size-4" /> Sebelumnya</Button><Button type="button" variant="outline" size="sm" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Berikutnya <ChevronRight className="size-4" /></Button></div></div>}
    </Card>
    {editorOpen && <ExamTestEditor test={editing} periods={periods} topics={topics} defaultTimeZone={defaultTimeZone} allExistingTags={allTestTags} onClose={() => setEditorOpen(false)} />}
    {deleting && <DeleteTestDialog test={deleting} onClose={() => setDeleting(null)} onRequestCascade={(item) => setCascadeTest(item)} />}
    <DevCascadeDeleteDialog
      open={cascadeTest !== null}
      onOpenChange={(open) => { if (!open) setCascadeTest(null); }}
      entityType="exam_test"
      entityId={cascadeTest?.id ?? null}
      entityTitle={cascadeTest?.name ?? ""}
    />
  </TooltipProvider>;
}
