"use client";

import { useEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDownToLine, CheckCircle2, CircleAlert, FileText, Info, ListChecks, Pencil, Plus, Trash2, UploadCloud, X } from "lucide-react";

import { previewQuestionWord, saveQuestionWord } from "@/app/data-modul/import-soal/actions";
import { QuestionRichDisplay } from "@/components/question-rich-display";
import { QuestionRichEditor } from "@/components/question-rich-editor";
import { sanitizeRichDocument } from "@/lib/question-rich.mjs";
import { SearchableCombobox, type ComboboxOption } from "@/components/searchable-combobox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { QuestionImportPart, QuestionImportPreview, QuestionImportQuestion, QuestionImportReviewQuestion } from "@/lib/question-import-types";
import type { QuestionTopicOption } from "@/lib/question-types";

const MAX_SIZE = 6 * 1024 * 1024;

function choiceLabel(index: number) {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

/**
 * Tampilan saat tidak diedit memakai renderer yang sama dengan daftar dan detail soal.
 * Editor rich text hanya muncul saat kotak difokuskan, dan keluar saat fokus pindah.
 */
function EditableRichPart({
  part,
  value,
  doc,
  label,
  imageLabel,
  onChange,
  disabled,
}: {
  part: QuestionImportPart;
  value: string;
  doc: unknown;
  label: string;
  imageLabel: string;
  onChange: (doc: unknown, text: string) => void;
  disabled: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const pointerDown = useRef(false);
  const isPrompt = label === "Isi soal";
  useEffect(() => {
    const down = () => { pointerDown.current = true; };
    const up = () => { pointerDown.current = false; };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
    };
  }, []);
  function leaveEditor(event: FocusEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    if (pointerDown.current) {
      // A click elsewhere: close only after the pointer is released, so the click reaches its target before the box shrinks.
      window.addEventListener("pointerup", () => { window.setTimeout(() => setEditing(false), 0); }, { once: true });
    } else {
      setEditing(false);
    }
  }
  const image = part.imageUrl
    ? <Image unoptimized loading="lazy" decoding="async" src={part.imageUrl} width={360} height={220} alt={imageLabel} className="mt-2 h-auto max-h-36 w-auto max-w-full rounded-md border border-border object-contain" />
    : null;

  if (editing && !disabled) {
    return <div
      className="import-rich-edit min-w-0 space-y-2"
      onBlur={leaveEditor}
      onKeyDown={(event) => { if (event.key === "Escape") setEditing(false); }}
    >
      <QuestionRichEditor
        id={part.id}
        label={label}
        initialText={value}
        initialDocument={doc}
        disabled={false}
        autoFocus
        onRichChange={onChange}
      />
      {image}
    </div>;
  }

  const empty = !value.trim() && !part.imageUrl;
  return <div
    role="button"
    tabIndex={disabled ? -1 : 0}
    aria-disabled={disabled}
    aria-label={`Edit ${label}`}
    // Open on mousedown: closing another editor shifts the layout before a click would complete.
    onMouseDown={(event) => { if (!disabled && event.button === 0) setEditing(true); }}
    onKeyDown={(event) => { if (!disabled && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); setEditing(true); } }}
    className={disabled
      ? "min-w-0 overflow-hidden rounded-lg bg-muted/30 px-3 py-2.5 text-sm leading-6 text-muted-foreground ring-1 ring-border/70"
      : "min-w-0 cursor-text overflow-hidden rounded-lg bg-background px-3 py-2.5 text-sm leading-6 ring-1 ring-border/70 hover:ring-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"}
  >
    {empty
      ? <p className="text-xs italic text-rose-700 dark:text-rose-300">{isPrompt ? "Klik untuk mengisi isi soal." : "Klik untuk mengisi pilihan."}</p>
      : <QuestionRichDisplay document={doc} fallback={value} image={image} imageIndex={isPrompt ? (part.imageIndex ?? null) : null} />}
    {empty ? image : null}
  </div>;
}

function validationMessages(question: QuestionImportQuestion): string[] {
  if (!question.included) return [];
  const messages: string[] = [];
  if (!question.prompt.text.trim() && !question.prompt.imageUrl) messages.push("Isi soal harus diisi atau memiliki gambar.");
  if (question.options.length !== 5) messages.push(`Pilihan harus tepat lima; saat ini ${question.options.length}.`);
  question.options.slice(0, 5).forEach((option, index) => {
    if (!option.text.trim() && !option.imageUrl) messages.push(`Pilihan ${choiceLabel(index)} harus diisi atau memiliki gambar.`);
  });
  if (question.correctIndex === null || question.correctIndex < 0 || question.correctIndex >= 5 || question.correctIndex >= question.options.length) {
    messages.push("Tentukan tepat satu kunci jawaban pada pilihan A–E.");
  }
  if (question.issues.length > 0 && !question.reviewed) messages.push("Periksa catatan format dari Word, lalu tandai sudah ditinjau atau keluarkan soal.");
  return messages;
}

/** Compare rich documents after sanitizing, so a reverted edit matches the original preview. */
function normalizedRich(doc: unknown): unknown {
  if (doc == null) return null;
  try { return sanitizeRichDocument(doc); } catch { return doc; }
}

function questionSignature(question: QuestionImportQuestion): string {
  return JSON.stringify([question.prompt.text, normalizedRich(question.prompt.rich), question.options.map((option) => [option.text, normalizedRich(option.rich)]), question.correctIndex]);
}

function AnswerPart({ part, value, index, correct, questionNumber, disabled, onPartChange, onKeyChange, onRemove }: {
  part: QuestionImportPart;
  value: string;
  index: number;
  correct: boolean;
  questionNumber: number;
  disabled: boolean;
  onPartChange: (doc: unknown, text: string) => void;
  onKeyChange: () => void;
  onRemove: () => void;
}) {
  const letter = choiceLabel(index);
  return <div className={correct ? "flex min-w-0 items-start gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50/60 p-2.5 dark:border-emerald-800 dark:bg-emerald-950/25" : "flex min-w-0 items-start gap-2.5 rounded-xl border border-border bg-card p-2.5"}>
    <button
      type="button"
      disabled={disabled}
      onClick={onKeyChange}
      aria-pressed={correct}
      aria-label={`Jadikan pilihan ${letter} kunci jawaban soal ${questionNumber}`}
      title={correct ? "Kunci jawaban (klik untuk membatalkan)" : "Klik untuk menjadikan kunci jawaban"}
      className={correct
        ? "mt-1 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-emerald-700 text-xs font-extrabold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-400 dark:text-emerald-950 dark:hover:bg-emerald-300"
        : "mt-1 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-muted text-xs font-extrabold text-foreground hover:border-emerald-400 hover:text-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"}
    >{letter}</button>
    <div className="min-w-0 flex-1">
      <EditableRichPart
        part={part}
        value={value}
        doc={part.rich}
        label={`Pilihan ${letter}`}
        imageLabel={`Gambar pilihan ${letter} soal ${questionNumber}`}
        onChange={onPartChange}
        disabled={disabled}
      />
    </div>
    <div className="flex shrink-0 flex-col items-end gap-1">
      {correct && <span className="whitespace-nowrap pt-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-200">✓ Kunci Jawaban</span>}
      <Button type="button" variant="ghost" size="icon-sm" disabled={disabled} onClick={onRemove} aria-label={`Hapus pilihan ${letter} soal ${questionNumber}`} title="Hapus pilihan">
        <X className="size-3.5" />
      </Button>
    </div>
  </div>;
}

function QuestionCard({ question, busy, edited, onChange, onAddOption, onRemoveOption, onToggleIncluded, onSetReviewed }: {
  question: QuestionImportQuestion;
  busy: boolean;
  edited: boolean;
  onChange: (update: (question: QuestionImportQuestion) => QuestionImportQuestion) => void;
  onAddOption: () => void;
  onRemoveOption: (index: number) => void;
  onToggleIncluded: () => void;
  onSetReviewed: (reviewed: boolean) => void;
}) {
  const messages = validationMessages(question);
  const ready = question.included && messages.length === 0;
  const frame = !question.included
    ? "border-border bg-muted/20 opacity-80"
    : ready
      ? "border-emerald-200 border-l-[3px] border-l-emerald-500 bg-card dark:border-emerald-900/70"
      : "border-rose-200 border-l-[3px] border-l-rose-500 bg-card dark:border-rose-900/70";
  const status: ReactNode = !question.included
    ? <Badge variant="secondary" className="rounded-full">Dikecualikan</Badge>
    : ready
      ? <Badge className="rounded-full bg-emerald-700 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-emerald-950"><CheckCircle2 className="size-3" /> Siap Import</Badge>
      : <Badge variant="outline" className="rounded-full border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"><CircleAlert className="size-3" /> Perlu diperiksa</Badge>;

  return <li className={`min-w-0 overflow-hidden rounded-2xl border ${frame}`}>
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-4 pb-2 pt-4 sm:px-5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h3 className="rounded-lg bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200">Soal ke-{question.number}</h3>
        <span className="rounded-lg border border-border px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">Pilihan Ganda</span>
        {edited && <Badge className="rounded-full bg-amber-500 text-white hover:bg-amber-500 dark:bg-amber-400 dark:text-amber-950"><Pencil className="size-3" /> Edited</Badge>}
        {status}
      </div>
      <Button type="button" variant="ghost" size={question.included ? "icon-sm" : "sm"} disabled={busy} onClick={onToggleIncluded} aria-label={question.included ? `Keluarkan soal ${question.number}` : `Sertakan soal ${question.number}`} title={question.included ? "Keluarkan dari import" : "Sertakan kembali"} className={question.included ? "text-muted-foreground" : "h-8 rounded-lg px-2.5 text-xs font-semibold text-primary"}>
        {question.included ? <Trash2 className="size-4" /> : "Sertakan"}
      </Button>
    </div>

    <div className="min-w-0 space-y-3 px-4 pb-4 sm:px-5">
      {question.issues.length > 0 && <div className="min-w-0 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs leading-5 dark:border-amber-900/70 dark:bg-amber-950/25">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-bold text-amber-900 dark:text-amber-100">⚠ Catatan dari dokumen Word</p>
          <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-100">
            <input type="checkbox" checked={question.reviewed} disabled={busy || !question.included} onChange={(event) => onSetReviewed(event.currentTarget.checked)} aria-label={`Tandai catatan Word soal ${question.number} sudah ditinjau`} className="size-4 accent-emerald-700" />
            Sudah ditinjau
          </label>
        </div>
        <div className="mt-1 space-y-1 break-words text-amber-950 dark:text-amber-100">{question.issues.map((issue) => <p key={issue.id}>• {issue.message}</p>)}</div>
      </div>}

      <section aria-label={`Isi soal ${question.number}`} className="min-w-0">
        <EditableRichPart
          part={question.prompt}
          value={question.prompt.text}
          doc={question.prompt.rich}
          label="Isi soal"
          imageLabel={`Gambar soal ${question.number}`}
          onChange={(doc, text) => onChange((current) => ({ ...current, prompt: { ...current.prompt, rich: doc, text } }))}
          disabled={busy || !question.included}
        />
      </section>

      <section aria-label={`Pilihan jawaban soal ${question.number}`} className="min-w-0 space-y-2">
        {question.options.map((option, index) => <AnswerPart
          key={option.id}
          part={option}
          value={option.text}
          index={index}
          correct={question.correctIndex === index}
          questionNumber={question.number}
          disabled={busy || !question.included}
          onPartChange={(doc, text) => onChange((current) => ({ ...current, options: current.options.map((part) => part.id === option.id ? { ...part, rich: doc, text } : part) }))}
          onKeyChange={() => onChange((current) => ({ ...current, correctIndex: current.correctIndex === index ? null : index }))}
          onRemove={() => onRemoveOption(index)}
        />)}
        {question.included && question.options.length < 5 && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onAddOption} className="h-8 rounded-lg"><Plus className="size-3.5" /> Tambah pilihan</Button>}
      </section>

      {messages.length > 0 && question.included && <div role="status" className="space-y-0.5 text-xs leading-5 text-rose-700 dark:text-rose-300">
        {messages.map((message) => <p key={`${question.number}-${message}`}>• {message}</p>)}
      </div>}
      {!question.included && <p className="text-xs text-muted-foreground">Soal ini tetap terlihat, tetapi tidak akan disimpan. Pilih “Sertakan” untuk mengimpornya kembali.</p>}
    </div>
  </li>;
}

function toReviewPayload(questions: QuestionImportQuestion[]): QuestionImportReviewQuestion[] {
  return questions.map((question) => ({
    number: question.number,
    included: question.included,
    reviewed: question.reviewed,
    prompt: question.prompt.text,
    promptRich: question.prompt.rich,
    options: question.options.map((option) => ({ sourceIndex: option.sourceIndex, text: option.text, rich: option.rich })),
    correctIndex: question.correctIndex,
  }));
}

function SummaryChip({ tone, children }: { tone: "info" | "ok" | "bad" | "muted"; children: ReactNode }) {
  const toneClass = tone === "info"
    ? "border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200"
    : tone === "ok"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
      : tone === "bad"
        ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
        : "border-border bg-muted/40 text-muted-foreground";
  return <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${toneClass}`}><span aria-hidden="true" className="size-1.5 rounded-full bg-current" />{children}</span>;
}

export function QuestionWordImportManager({ topics }: { topics: QuestionTopicOption[] }) {
  const router = useRouter();
  const [topicId, setTopicId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<QuestionImportPreview | null>(null);
  const [completed, setCompleted] = useState<{ count: number; alreadySaved: boolean } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"preview" | "save" | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const optionIdRef = useRef(0);
  const [baseline, setBaseline] = useState<Record<number, string>>({});

  const topicOptions = useMemo<ComboboxOption[]>(
    () => topics.map((topic) => ({ value: topic.id, label: topic.name, tags: topic.tags ?? [], badge: `${topic.questionCount ?? 0} soal` })),
    [topics],
  );
  const totalQuestions = preview?.questions.length ?? 0;
  const includedQuestions = preview?.questions.filter((question) => question.included) ?? [];
  const excludedCount = totalQuestions - includedQuestions.length;
  const readyCount = includedQuestions.filter((question) => validationMessages(question).length === 0).length;
  const needsReviewCount = includedQuestions.length - readyCount;
  const canSave = Boolean(preview && includedQuestions.length > 0 && readyCount === includedQuestions.length && !busy);

  function clearResult() {
    setPreview(null);
    setBaseline({});
    setCompleted(null);
    setError("");
  }
  function makeForm() {
    const data = new FormData();
    data.set("topicId", topicId);
    if (file) data.set("file", file);
    return data;
  }
  function updateQuestion(number: number, update: (question: QuestionImportQuestion) => QuestionImportQuestion) {
    setPreview((current) => current ? ({ ...current, questions: current.questions.map((question) => question.number === number ? update(question) : question) }) : current);
  }
  function addOption(number: number) {
    const id = `new-${number}-${++optionIdRef.current}`;
    updateQuestion(number, (question) => question.options.length >= 5 ? question : ({ ...question, options: [...question.options, { id, sourceIndex: null, text: "", rich: null, imageUrl: null }] }));
  }
  function removeOption(number: number, index: number) {
    updateQuestion(number, (question) => {
      const nextOptions = question.options.filter((_, optionIndex) => optionIndex !== index);
      const nextCorrect = question.correctIndex === index ? null : question.correctIndex !== null && question.correctIndex > index ? question.correctIndex - 1 : question.correctIndex;
      return { ...question, options: nextOptions, correctIndex: nextCorrect };
    });
  }
  function toggleIncluded(number: number) {
    updateQuestion(number, (question) => ({ ...question, included: !question.included }));
  }
  function setReviewed(number: number, reviewed: boolean) {
    updateQuestion(number, (question) => ({ ...question, reviewed }));
  }

  async function handlePreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    clearResult();
    if (!topicId) return setError("Pilih topik atau mata pelajaran terlebih dahulu.");
    if (!file || !file.name.toLowerCase().endsWith(".docx")) return setError("Pilih file Word .docx.");
    if (!file.size || file.size > MAX_SIZE) return setError("Ukuran file harus lebih dari 0 dan maksimal 6 MiB.");
    setBusy("preview");
    try {
      const result = await previewQuestionWord(makeForm());
      if (!result.ok) return setError(result.error);
      setPreview(result.preview);
      setBaseline(Object.fromEntries(result.preview.questions.map((question) => [question.number, questionSignature(question)])));
      window.requestAnimationFrame(() => document.getElementById("pratinjau-soal")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch { setError("Pratinjau belum dapat dibuat. Periksa sesi dan koneksi, lalu coba lagi."); }
    finally { setBusy(null); }
  }
  async function handleSave() {
    if (!canSave || !preview || !file || !topicId) return;
    const data = makeForm();
    data.set("previewToken", preview.token);
    data.set("operationId", preview.operationId);
    data.set("reviewQuestions", JSON.stringify(toReviewPayload(preview.questions)));
    setError(""); setBusy("save");
    try {
      const result = await saveQuestionWord(data);
      setConfirmOpen(false);
      if (!result.ok) return setError(result.error);
      setCompleted({ count: result.count, alreadySaved: result.alreadySaved });
      setPreview(null); setFile(null); if (document.getElementById("question-import-file") instanceof HTMLInputElement) (document.getElementById("question-import-file") as HTMLInputElement).value = "";
      router.refresh();
    } catch {
      setConfirmOpen(false);
      setError("Hasil penyimpanan belum dapat dipastikan. Periksa Manajemen Soal; jika perlu, coba simpan lagi pratinjau dengan isi dan pilihan yang sama.");
    } finally { setBusy(null); }
  }

  const isEdited = (question: QuestionImportQuestion) => question.included && baseline[question.number] !== undefined && questionSignature(question) !== baseline[question.number];
  const topicName = topics.find((topic) => topic.id === topicId)?.name;
  const importLabel = canSave ? `Import ${includedQuestions.length} Soal Valid${topicName ? ` ke ${topicName}` : ""}` : "Import";
  const hint = !preview
    ? ""
    : includedQuestions.length === 0
      ? "Belum ada soal yang disertakan untuk diimpor."
      : needsReviewCount > 0
        ? `Perbaiki ${needsReviewCount} soal bertanda merah sebelum import. Soal yang dikecualikan tidak diperiksa.`
        : "";

  return <div className="min-w-0 w-full max-w-full space-y-4">
    <Alert className="min-w-0 rounded-2xl border-[#e3e6fa] bg-[#f2f3ff] px-4 py-3 text-[#4b5893] dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200"><Info className="size-4 text-[#727fc8] dark:text-indigo-300" /><AlertTitle className="text-[12px] font-bold">Tinjau, edit, lalu simpan</AlertTitle><AlertDescription className="mt-0.5 break-words text-[12px] leading-5 text-[#6873a0] dark:text-indigo-200/70">Semua draf soal yang dapat dikenali akan ditampilkan. Lengkapi prompt, lima pilihan, dan satu kunci jawaban; soal yang tidak ingin diimpor bisa dikeluarkan. Tidak ada perubahan sebelum Anda menyimpan.</AlertDescription></Alert>
    {topics.length === 0 && <Alert><Info className="size-4" /><AlertTitle>Siapkan kategori</AlertTitle><AlertDescription>Tambahkan <Link href="/data-modul/topik" className="underline">topik atau mata pelajaran</Link> terlebih dahulu.</AlertDescription></Alert>}
    {error && <Alert variant="destructive" role="alert" className="min-w-0 rounded-2xl"><CircleAlert className="size-4" /><AlertTitle>Perlu diperiksa</AlertTitle><AlertDescription className="break-words">{error}</AlertDescription></Alert>}
    {completed && <Alert role="status" className="rounded-2xl border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100"><CheckCircle2 className="size-4" /><AlertTitle>Impor selesai</AlertTitle><AlertDescription>{completed.alreadySaved ? "Pratinjau ini sebelumnya sudah tersimpan; tidak ada soal ganda yang ditambahkan." : `${completed.count} soal berhasil ditambahkan.`} <Link href="/data-modul/soal" className="font-semibold underline">Lihat Bank Soal</Link>.</AlertDescription></Alert>}

    <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(250px,0.9fr)]">
      <Card className="min-w-0 gap-0 overflow-visible rounded-2xl p-4 ring-1 ring-border sm:p-5">
        <div className="flex min-w-0 items-center gap-2.5"><span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"><UploadCloud className="size-4" /></span><div className="min-w-0"><h2 className="text-sm font-bold">Pilih file dan kategori</h2><p className="text-[11px] text-muted-foreground">File .docx · maksimal 6 MiB · hingga 100 soal</p></div></div>
        <form onSubmit={handlePreview} className="mt-4 min-w-0 space-y-3.5">
          <div className="min-w-0 space-y-1.5">
            <label htmlFor="question-import-topic" className="text-xs font-semibold">Topik / mata pelajaran <span className="text-destructive">*</span></label>
            <SearchableCombobox id="question-import-topic" name="topicId" options={topicOptions} value={topicId} onChange={(value) => { setTopicId(value); clearResult(); }} placeholder="Pilih kategori" searchPlaceholder="Cari nama mata pelajaran atau tag..." required disabled={Boolean(busy) || topics.length === 0} />
          </div>
          <div className="min-w-0 space-y-1.5"><label htmlFor="question-import-file" className="text-xs font-semibold">File Word <span className="text-destructive">*</span></label><Input id="question-import-file" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" disabled={Boolean(busy)} onChange={(event) => { setFile(event.currentTarget.files?.[0] ?? null); clearResult(); }} className="h-auto min-h-10 w-full min-w-0 rounded-xl py-2 file:mr-2 file:max-w-28 file:text-[11px] file:font-semibold" /><p className="text-[10px] leading-4 text-muted-foreground">Format: tabel dengan kolom No · Jenis · Isi · Jawaban. PDF tidak didukung.</p></div>
          <Button type="submit" disabled={Boolean(busy) || !topics.length || Boolean(preview)} className="h-9 w-full rounded-xl font-semibold sm:w-auto">{busy === "preview" ? <Spinner aria-hidden="true" /> : <ListChecks className="size-4" />} {busy === "preview" ? "Memeriksa file…" : "Periksa pratinjau"}</Button>
        </form>
      </Card>
      <Card className="min-w-0 gap-0 rounded-2xl p-4 ring-1 ring-border sm:p-5">
        <div className="flex min-w-0 items-center gap-2.5"><span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"><FileText className="size-4" /></span><div className="min-w-0"><h2 className="text-sm font-bold">Panduan singkat</h2><p className="text-[11px] text-muted-foreground">Periksa setiap status sebelum impor</p></div></div>
        <ol className="mt-3 list-decimal space-y-1.5 pl-4 text-[11px] leading-4 text-muted-foreground"><li>Template memakai satu baris <strong>SOAL</strong> diikuti lima baris <strong>JAWABAN</strong>.</li><li>Kolom Jawaban bernilai 1 untuk kunci dan 0 untuk pilihan lain.</li><li>Catatan format Word perlu ditinjau; soal yang tidak dipertahankan dapat dikeluarkan.</li><li>Isi Word yang diedit menjadi teks biasa pada bagian itu; gambar yang terbaca tetap dipertahankan.</li></ol>
        <Button asChild variant="outline" className="mt-3 h-9 w-full rounded-xl text-xs font-semibold"><a href="/templates/template-soal-nusacbt.docx" download><ArrowDownToLine className="size-4" /> Unduh template Word</a></Button>
      </Card>
    </div>

    {preview && <section id="pratinjau-soal" aria-labelledby="pratinjau-soal-heading" className="min-w-0 max-w-full overflow-x-clip rounded-2xl border border-border bg-card text-card-foreground shadow-xs">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 id="pratinjau-soal-heading" className="text-base font-bold">Pratinjau Soal Import</h2>
            {file && <span className="max-w-full truncate rounded-lg border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">{file.name}</span>}
          </div>
          <p className="mt-1 break-words text-xs leading-5 text-muted-foreground">Semua draf ditampilkan. Periksa soal, pilihan jawaban, dan kunci jawaban sebelum menyimpan ke Bank Soal. Kategori <strong>{preview.topicName}</strong>.</p>
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap gap-2 px-4 pt-4 sm:px-5" aria-live="polite">
        <SummaryChip tone="info">Total {totalQuestions} Soal Terdeteksi</SummaryChip>
        <SummaryChip tone="ok">{readyCount} Valid</SummaryChip>
        <SummaryChip tone="bad">{needsReviewCount} Perlu Perhatian</SummaryChip>
        {excludedCount > 0 && <SummaryChip tone="muted">{excludedCount} Dikecualikan</SummaryChip>}
      </div>

      <ol aria-label="Pratinjau impor soal" className="min-w-0 space-y-3 p-4 sm:p-5">
        {preview.questions.map((question) => <QuestionCard
          key={question.number}
          question={question}
          busy={Boolean(busy)}
          edited={isEdited(question)}
          onChange={(update) => updateQuestion(question.number, update)}
          onAddOption={() => addOption(question.number)}
          onRemoveOption={(index) => removeOption(question.number, index)}
          onToggleIncluded={() => toggleIncluded(question.number)}
          onSetReviewed={(reviewed) => setReviewed(question.number, reviewed)}
        />)}
      </ol>
      <div className="sticky bottom-0 z-10 flex min-w-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-card/95 px-4 py-3 shadow-[0_-6px_18px_rgba(15,23,42,0.08)] backdrop-blur sm:px-5">
        <p className="min-w-0 flex-1 text-xs leading-5 text-muted-foreground" aria-live="polite">{hint}</p>
        <div className="flex shrink-0 items-center gap-2">
          <Button type="button" variant="outline" disabled={Boolean(busy)} onClick={clearResult} className="h-9 rounded-xl font-semibold">Batal</Button>
          <Button type="button" disabled={!canSave} onClick={() => setConfirmOpen(true)} title={importLabel} className="h-9 max-w-full truncate rounded-xl font-semibold">{importLabel}</Button>
        </div>
      </div>
    </section>}

    <Dialog open={confirmOpen} onOpenChange={(open) => { if (!busy) setConfirmOpen(open); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-md" showCloseButton={!busy} onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }} onInteractOutside={(event) => { if (busy) event.preventDefault(); }}>
        <DialogHeader><DialogTitle className="text-lg font-bold">Simpan hasil impor?</DialogTitle><DialogDescription>Tambahkan {includedQuestions.length} soal yang dipertahankan ke kategori <strong className="text-foreground">{preview?.topicName}</strong>. Soal lama tidak ditimpa.</DialogDescription></DialogHeader>
        <p className="text-xs leading-5 text-muted-foreground">Soal yang dikeluarkan tidak akan disimpan. Pastikan prompt, lima pilihan, dan kunci jawaban sudah benar.</p>
        <DialogFooter><Button type="button" variant="outline" disabled={Boolean(busy)} onClick={() => setConfirmOpen(false)}>Batal</Button><Button type="button" disabled={!canSave} onClick={handleSave}>{busy === "save" && <Spinner aria-hidden="true" />}{busy === "save" ? "Menyimpan…" : "Ya, simpan impor"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
