"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDownToLine, CheckCircle2, CircleAlert, FileText, Info, ListChecks, Plus, Trash2, UploadCloud } from "lucide-react";

import { previewQuestionWord, saveQuestionWord } from "@/app/data-modul/import-soal/actions";
import { QuestionRichDisplay } from "@/components/question-rich-display";
import { SearchableCombobox, type ComboboxOption } from "@/components/searchable-combobox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import type { QuestionImportPart, QuestionImportPreview, QuestionImportQuestion, QuestionImportReviewQuestion } from "@/lib/question-import-types";
import type { QuestionTopicOption } from "@/lib/question-types";

const MAX_SIZE = 6 * 1024 * 1024;

function choiceLabel(index: number) {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

function EditablePart({
  part,
  value,
  label,
  imageLabel,
  onChange,
  disabled,
  rows,
}: {
  part: QuestionImportPart;
  value: string;
  label: string;
  imageLabel: string;
  onChange: (value: string) => void;
  disabled: boolean;
  rows: number;
}) {
  const unchanged = value === part.text;
  const hasPreview = Boolean(value.trim() || part.imageUrl || (unchanged && part.rich));
  return <div className="min-w-0 space-y-2">
    {hasPreview && <div className="min-w-0 overflow-hidden rounded-lg bg-background px-3 py-2.5 text-sm leading-6 ring-1 ring-border/70">
      <QuestionRichDisplay document={unchanged ? part.rich : null} fallback={value} />
      {part.imageUrl && <Image unoptimized loading="lazy" decoding="async" src={part.imageUrl} width={360} height={220} alt={imageLabel} className="mt-2 h-auto max-h-36 w-auto max-w-full rounded-md border border-border object-contain" />}
    </div>}
    <label className="sr-only" htmlFor={part.id}>{label}</label>
    <Textarea
      id={part.id}
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
      disabled={disabled}
      rows={rows}
      maxLength={label === "Isi soal" ? 5000 : 2000}
      className="min-h-11 w-full min-w-0 resize-y rounded-lg bg-background text-sm leading-6"
      placeholder={label === "Isi soal" ? "Tulis isi soal…" : "Tulis isi pilihan…"}
      aria-label={label}
    />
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

function AnswerPart({ part, value, index, correct, questionNumber, disabled, onTextChange, onKeyChange, onRemove }: {
  part: QuestionImportPart;
  value: string;
  index: number;
  correct: boolean;
  questionNumber: number;
  disabled: boolean;
  onTextChange: (value: string) => void;
  onKeyChange: () => void;
  onRemove: () => void;
}) {
  const letter = choiceLabel(index);
  return <div className={correct ? "min-w-0 rounded-xl border border-emerald-300 bg-emerald-50/60 p-3 dark:border-emerald-800 dark:bg-emerald-950/25" : "min-w-0 rounded-xl border border-border bg-card p-3"}>
    <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <span className={correct ? "flex size-7 shrink-0 items-center justify-center rounded-lg bg-emerald-700 text-xs font-extrabold text-white dark:bg-emerald-400 dark:text-emerald-950" : "flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-extrabold text-foreground"}>{letter}</span>
        <label className="flex min-w-0 cursor-pointer items-center gap-2 text-xs font-semibold" htmlFor={`question-${questionNumber}-key-${part.id}`}>
          <input
            id={`question-${questionNumber}-key-${part.id}`}
            type="radio"
            name={`question-${questionNumber}-correct`}
            checked={correct}
            onChange={onKeyChange}
            disabled={disabled}
            aria-label={`Jadikan pilihan ${letter} kunci jawaban soal ${questionNumber}`}
            className="size-4 accent-emerald-700"
          />
          <span className={correct ? "text-emerald-800 dark:text-emerald-200" : "text-muted-foreground"}>{correct ? "Kunci jawaban" : "Jadikan kunci"}</span>
        </label>
      </div>
      <Button type="button" variant="ghost" size="icon-sm" disabled={disabled} onClick={onRemove} aria-label={`Hapus pilihan ${letter} soal ${questionNumber}`} title="Hapus pilihan">
        <Trash2 className="size-4" />
      </Button>
    </div>
    <EditablePart
      part={part}
      value={value}
      label={`Pilihan ${letter}`}
      imageLabel={`Gambar pilihan ${letter} soal ${questionNumber}`}
      onChange={onTextChange}
      disabled={disabled}
      rows={2}
    />
  </div>;
}

function QuestionCard({ question, busy, onChange, onAddOption, onRemoveOption, onToggleIncluded, onMarkReviewed }: {
  question: QuestionImportQuestion;
  busy: boolean;
  onChange: (update: (question: QuestionImportQuestion) => QuestionImportQuestion) => void;
  onAddOption: () => void;
  onRemoveOption: (index: number) => void;
  onToggleIncluded: () => void;
  onMarkReviewed: () => void;
}) {
  const messages = validationMessages(question);
  const ready = question.included && messages.length === 0;
  const status = !question.included
    ? <Badge variant="secondary" className="rounded-full">Dikecualikan</Badge>
    : ready
      ? <Badge className="rounded-full bg-emerald-700 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-emerald-950"><CheckCircle2 className="size-3" /> Siap</Badge>
      : <Badge variant="outline" className="rounded-full border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"><CircleAlert className="size-3" /> Perlu diperiksa</Badge>;

  return <li className={!question.included ? "min-w-0 overflow-hidden rounded-2xl border border-border bg-muted/20" : ready ? "min-w-0 overflow-hidden rounded-2xl border border-emerald-200 bg-card dark:border-emerald-900/70" : "min-w-0 overflow-hidden rounded-2xl border border-amber-200 bg-card dark:border-amber-900/70"}>
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden="true" className={ready ? "flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-sm font-black tabular-nums text-white dark:bg-emerald-400 dark:text-emerald-950" : "flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-sm font-black tabular-nums"}>{question.number}</span>
        <div className="min-w-0"><h3 className="font-bold">Soal ke-{question.number}</h3><p className="text-[11px] text-muted-foreground">{question.options.length} pilihan · {question.issues.length ? `${question.issues.length} catatan Word` : "tanpa catatan format"}</p></div>
      </div>
      <div className="flex shrink-0 items-center gap-2">{status}<Button type="button" size="sm" variant={question.included ? "outline" : "default"} disabled={busy} onClick={onToggleIncluded} className="h-8 rounded-lg px-2.5 text-xs">{question.included ? "Keluarkan" : "Sertakan"}</Button></div>
    </div>
    <div className="min-w-0 space-y-4 p-3 sm:p-4">
      {question.issues.length > 0 && <div className="min-w-0 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs leading-5 dark:border-amber-900/70 dark:bg-amber-950/25">
        <div className="flex flex-wrap items-start justify-between gap-2"><p className="font-bold text-amber-900 dark:text-amber-100">Catatan dari dokumen Word</p>{question.reviewed ? <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">Sudah ditinjau</span> : <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onMarkReviewed} className="h-7 rounded-lg border-amber-300 bg-background px-2 text-[11px]">Tandai sudah ditinjau</Button>}</div>
        <ul className="mt-1 list-disc space-y-1 pl-4 text-amber-950 dark:text-amber-100">{question.issues.map((issue) => <li key={issue.id} className="break-words">{issue.message}</li>)}</ul>
      </div>}

      <section aria-label={`Isi soal ${question.number}`} className="min-w-0 rounded-xl border border-border p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h4 className="text-xs font-bold">Isi soal</h4><span className="text-[10px] text-muted-foreground">Maks. 5.000 karakter</span></div>
        <EditablePart
          part={question.prompt}
          value={question.prompt.text}
          label="Isi soal"
          imageLabel={`Gambar soal ${question.number}`}
          onChange={(value) => onChange((current) => ({ ...current, prompt: { ...current.prompt, text: value } }))}
          disabled={busy}
          rows={3}
        />
      </section>

      <section aria-label={`Pilihan jawaban soal ${question.number}`} className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-xs font-bold">Pilihan jawaban</h4><span className="text-[10px] text-muted-foreground">Pilih satu kunci jawaban</span></div>
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
          {question.options.map((option, index) => <AnswerPart
            key={option.id}
            part={option}
            value={option.text}
            index={index}
            correct={question.correctIndex === index}
            questionNumber={question.number}
            disabled={busy}
            onTextChange={(value) => onChange((current) => ({ ...current, options: current.options.map((part) => part.id === option.id ? { ...part, text: value } : part) }))}
            onKeyChange={() => onChange((current) => ({ ...current, correctIndex: index }))}
            onRemove={() => onRemoveOption(index)}
          />)}
        </div>
        {question.options.length < 5 && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onAddOption} className="h-8 rounded-lg"><Plus className="size-3.5" /> Tambah pilihan</Button>}
      </section>

      {messages.length > 0 && question.included && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs leading-5 text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/25 dark:text-amber-100">
        <p className="font-bold">Belum siap diimpor</p><ul className="mt-1 list-disc space-y-0.5 pl-4">{messages.map((message, index) => <li key={`${question.number}-check-${index}`}>{message}</li>)}</ul>
      </div>}
      {!question.included && <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">Soal ini tetap terlihat untuk ditinjau, tetapi tidak akan disimpan. Pilih “Sertakan” jika ingin mengimpornya.</p>}
    </div>
  </li>;
}

function toReviewPayload(questions: QuestionImportQuestion[]): QuestionImportReviewQuestion[] {
  return questions.map((question) => ({
    number: question.number,
    included: question.included,
    reviewed: question.reviewed,
    prompt: question.prompt.text,
    options: question.options.map((option) => ({ sourceIndex: option.sourceIndex, text: option.text })),
    correctIndex: question.correctIndex,
  }));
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
  function markReviewed(number: number) {
    updateQuestion(number, (question) => ({ ...question, reviewed: true }));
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
        <ol className="mt-3 list-decimal space-y-1.5 pl-4 text-[11px] leading-4 text-muted-foreground"><li>Template memakai satu baris <strong>SOAL</strong> diikuti lima baris <strong>JAWABAN</strong>.</li><li>Kolom Jawaban bernilai 1 untuk kunci dan 0 untuk pilihan lain.</li><li>Catatan format Word perlu ditinjau; soal yang tidak dipertahankan dapat dikecualikan.</li><li>Isi Word yang diedit menjadi teks biasa pada bagian itu; gambar yang terbaca tetap dipertahankan.</li></ol>
        <Button asChild variant="outline" className="mt-3 h-9 w-full rounded-xl text-xs font-semibold"><a href="/templates/template-soal-nusacbt.docx" download><ArrowDownToLine className="size-4" /> Unduh template Word</a></Button>
      </Card>
    </div>

    {preview && <section id="pratinjau-soal" aria-labelledby="pratinjau-soal-heading" className="min-w-0 max-w-full overflow-x-clip rounded-2xl bg-card text-card-foreground ring-1 ring-border shadow-xs">
      <div className="min-w-0 border-b border-border p-4 sm:p-5">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div className="min-w-0"><h2 id="pratinjau-soal-heading" className="text-base font-bold">Pratinjau soal</h2><p className="mt-1 break-words text-xs text-muted-foreground">Kategori <strong>{preview.topicName}</strong> · perubahan belum disimpan</p></div>
          <Badge variant="secondary" className="shrink-0 rounded-full">{totalQuestions} draf soal</Badge>
        </div>
        <div className="mt-4 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4" aria-live="polite">
          <div className="min-w-0 rounded-xl bg-muted/50 px-3 py-2"><p className="text-[10px] font-semibold text-muted-foreground">TOTAL</p><p className="mt-0.5 text-lg font-extrabold tabular-nums">{totalQuestions}</p></div>
          <div className="min-w-0 rounded-xl bg-emerald-50 px-3 py-2 text-emerald-900 dark:bg-emerald-950/35 dark:text-emerald-100"><p className="text-[10px] font-semibold">SIAP</p><p className="mt-0.5 text-lg font-extrabold tabular-nums">{readyCount}</p></div>
          <div className="min-w-0 rounded-xl bg-amber-50 px-3 py-2 text-amber-950 dark:bg-amber-950/35 dark:text-amber-100"><p className="text-[10px] font-semibold">PERLU DITINJAU</p><p className="mt-0.5 text-lg font-extrabold tabular-nums">{needsReviewCount}</p></div>
          <div className="min-w-0 rounded-xl bg-muted/50 px-3 py-2"><p className="text-[10px] font-semibold text-muted-foreground">DIKECUALIKAN</p><p className="mt-0.5 text-lg font-extrabold tabular-nums">{excludedCount}</p></div>
        </div>
        <p className="mt-3 text-[11px] leading-5 text-muted-foreground">Semua draf ditampilkan. Pilih lingkaran untuk menetapkan kunci, edit teks langsung, dan tandai catatan format setelah diperiksa.</p>
      </div>

      <ol aria-label="Pratinjau impor soal" className="min-w-0 space-y-3 p-3 sm:p-4">
        {preview.questions.map((question) => <QuestionCard
          key={question.number}
          question={question}
          busy={Boolean(busy)}
          onChange={(update) => updateQuestion(question.number, update)}
          onAddOption={() => addOption(question.number)}
          onRemoveOption={(index) => removeOption(question.number, index)}
          onToggleIncluded={() => toggleIncluded(question.number)}
          onMarkReviewed={() => markReviewed(question.number)}
        />)}
      </ol>
      <div className="sticky bottom-0 z-10 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-b-2xl border-t border-border bg-card/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-card/85 sm:px-5">
        <p className="min-w-0 flex-1 text-[11px] leading-4 text-muted-foreground">{readyCount === includedQuestions.length && includedQuestions.length > 0 ? `${readyCount} soal siap disimpan.` : "Impor aktif setelah semua soal yang disertakan memiliki isi, lima pilihan, dan satu kunci."}</p>
        <Button type="button" aria-label="Simpan hasil impor" disabled={!canSave} onClick={() => setConfirmOpen(true)} className="h-9 shrink-0 rounded-xl font-semibold">Simpan {includedQuestions.length > 0 ? `${includedQuestions.length} soal` : "impor"}</Button>
      </div>
    </section>}

    <Dialog open={confirmOpen} onOpenChange={(open) => { if (!busy) setConfirmOpen(open); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-md" showCloseButton={!busy} onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }} onInteractOutside={(event) => { if (busy) event.preventDefault(); }}>
        <DialogHeader><DialogTitle className="text-lg font-bold">Simpan hasil impor?</DialogTitle><DialogDescription>Tambahkan {includedQuestions.length} soal yang dipertahankan ke kategori <strong className="text-foreground">{preview?.topicName}</strong>. Soal lama tidak ditimpa.</DialogDescription></DialogHeader>
        <p className="text-xs leading-5 text-muted-foreground">Soal yang dikecualikan tidak akan disimpan. Pastikan prompt, lima pilihan, dan kunci jawaban sudah benar.</p>
        <DialogFooter><Button type="button" variant="outline" disabled={Boolean(busy)} onClick={() => setConfirmOpen(false)}>Batal</Button><Button type="button" disabled={!canSave} onClick={handleSave}>{busy === "save" && <Spinner aria-hidden="true" />}{busy === "save" ? "Menyimpan…" : "Ya, simpan impor"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
