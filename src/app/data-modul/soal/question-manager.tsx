"use client";

import { Label } from "@/components/ui/label";
import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, BookOpenCheck, ChevronLeft, ChevronRight, Eye, ImageIcon, Info, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { deleteQuestion, deleteQuestions, deleteTopicQuestions, loadQuestionRefsForFilter, saveQuestion } from "@/app/data-modul/soal/actions";
import { useCanDevCascadeDelete } from "@/components/admin-user-context";
import { DevCascadeDeleteDialog } from "@/components/dev-cascade-delete-dialog";
import { QuestionRichDisplay } from "@/components/question-rich-display";
import { QuestionRichEditor } from "@/components/question-rich-editor";
import { SearchableCombobox, type ComboboxOption } from "@/components/searchable-combobox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { QUESTION_IMAGE_SLOTS, QUESTION_LETTERS, type Question, type QuestionImageSlot, type QuestionTopicOption } from "@/lib/question-types";
import { formatTopicLabel } from "@/lib/topic-validation.mjs";
import { FormCheckbox } from "@/components/form-checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

const PAGE_SIZE = 25;
// Batas yang sama dengan server (QUESTION_BATCH_MAX).
const BATCH_DELETE_MAX = 500;
// Pemeriksaan awal untuk pengalaman pengguna; server tetap memverifikasi ulang.
const IMAGE_MAX_BYTES = 1024 * 1024;
const dialogClass = "max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-3xl";
type QuestionError = { message: string; reload?: boolean } | null;

function ErrorNotice({ error, onReload }: { error: NonNullable<QuestionError>; onReload: () => void }) {
  return <Alert variant="destructive" role="alert"><Info className="size-4" /><AlertDescription><span>{error.message}</span>{error.reload && <Button type="button" variant="outline" size="sm" className="mt-3 block" onClick={onReload}>Muat ulang daftar</Button>}</AlertDescription></Alert>;
}

function QuestionImage({ question, slot, alt }: { question: Question; slot: QuestionImageSlot; alt: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = `/api/admin/soal/${question.id}/${slot}?versi=${encodeURIComponent(question.revision)}`;
  if (failedSrc === src) return <p role="status" className="mt-2 text-xs leading-5 text-destructive">Gambar tidak dapat dimuat atau soal telah berubah. Tutup dialog dan muat ulang daftar.</p>;
  return <Image src={src} unoptimized width={360} height={220} alt={alt} onError={() => setFailedSrc(src)} className="mt-2 h-auto max-h-44 w-auto max-w-full rounded-lg border border-border object-contain" />;
}

function ImageField({ question, slot, hasImage, disabled }: { question: Question | null; slot: QuestionImageSlot; hasImage: boolean; disabled: boolean }) {
  const label = slot === "prompt" ? "Gambar soal" : `Gambar pilihan ${slot}`;
  const id = `image-${slot}`;
  return (
    <div className="space-y-2 rounded-xl border border-dashed border-border bg-muted/20 p-3">
      <Label htmlFor={id} className="flex items-center gap-2 text-[12px] font-semibold"><ImageIcon className="size-4" /> {label}</Label>
      {question && hasImage && <QuestionImage question={question} slot={slot} alt={`${label} yang tersimpan`} />}
      <Input id={id} type="file" name={`image_${slot}`} accept="image/png,image/jpeg" disabled={disabled} className="h-auto max-w-full py-2 text-xs" />
      <p className="text-[11px] leading-5 text-muted-foreground">PNG/JPEG, maksimal 1 MiB sebelum dan sesudah diproses. {hasImage ? "Pilih file baru untuk mengganti; gambar baru tampil setelah disimpan." : "Gambar baru tampil setelah disimpan."}</p>
      {hasImage && <Label className="flex items-center gap-2 text-[12px]"><FormCheckbox name={`remove_${slot}`} value="1" aria-label={`Hapus ${label} tersimpan`} disabled={disabled} className="accent-primary" /> Hapus gambar tersimpan</Label>}
    </div>
  );
}

function QuestionEditor({
  question,
  defaultTopicId,
  lockedTopicId = "",
  topicOptions,
  open,
  onOpenChange,
}: {
  question: Question | null;
  defaultTopicId: string;
  lockedTopicId?: string;
  topicOptions: ComboboxOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const isTopicLocked = Boolean(lockedTopicId) && !question;
  const [selectedTopicId, setSelectedTopicId] = useState(isTopicLocked ? lockedTopicId : (question?.topicId ?? defaultTopicId));
  const [error, setError] = useState<QuestionError>(null);
  const [pending, startTransition] = useTransition();

  function changeOpen(next: boolean) {
    if (pending) return;
    if (!next) setError(null);
    onOpenChange(next);
  }
  function reload() { setError(null); onOpenChange(false); router.refresh(); }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const topicToSubmit = isTopicLocked ? lockedTopicId : selectedTopicId;
    if (!topicToSubmit) {
      setError({ message: "Pilih topik / mata pelajaran terlebih dahulu." });
      return;
    }
    const data = new FormData(event.currentTarget);
    data.set("topicId", topicToSubmit);
    // Field file yang tidak dipilih harus dihapus sebelum serialisasi Server Action;
    // beberapa runtime memberi nama "blob" pada File kosong setelah transport.
    for (const slot of QUESTION_IMAGE_SLOTS) {
      const value = data.get(`image_${slot}`);
      if (!(value instanceof File)) continue;
      if (value.size === 0 && value.name === "") { data.delete(`image_${slot}`); continue; }
      if (value.size === 0 || value.size > IMAGE_MAX_BYTES) {
        const label = slot === "prompt" ? "Gambar soal" : `Gambar pilihan ${slot}`;
        setError({ message: `${label}: ukuran harus 1 byte sampai 1 MiB.` });
        return;
      }
    }
    if (question) { data.set("id", question.id); data.set("revision", question.revision); }
    setError(null);
    startTransition(async () => {
      try {
        const result = await saveQuestion(data);
        if (!result.ok) return setError({ message: result.error, reload: result.reload });
        onOpenChange(false);
        toast.success(result.message);
        router.refresh();
      } catch {
        setError({ message: "Hasil penyimpanan belum dapat dipastikan. Periksa sesi dan koneksi, lalu muat ulang daftar sebelum mencoba lagi.", reload: true });
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className={dialogClass} showCloseButton={!pending} onEscapeKeyDown={(event) => { if (pending) event.preventDefault(); }} onInteractOutside={(event) => { if (pending) event.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">{question ? "Ubah soal" : "Tambah soal"}</DialogTitle>
          <DialogDescription>Pilih satu mata pelajaran, isi soal dan lima pilihan, lalu tandai tepat satu jawaban benar. Setiap bagian boleh berupa teks, satu gambar, atau keduanya. Perubahan baru tersimpan setelah tombol Simpan soal berhasil.</DialogDescription>
        </DialogHeader>
        <form key={`${question?.id ?? "baru"}-${lockedTopicId || defaultTopicId}-${open}`} onSubmit={submit} className="space-y-5 pt-1">
          <p className="text-[11px] leading-5 text-muted-foreground">Untuk rumus Word, aktifkan “Copy MathML to the clipboard as plain text”, lalu salin satu Equation dan tempel pada posisi kursor. Salin teks/tabel terpisah dari rumus. Word 2013 belum diuji langsung.</p>
          <div className="space-y-2">
            <Label htmlFor="question-topic" className="text-sm font-semibold">Topik / mata pelajaran <span className="text-destructive">*</span></Label>
            <SearchableCombobox
              id="question-topic"
              name="topicId"
              options={topicOptions}
              value={selectedTopicId}
              onChange={(val) => {
                if (!isTopicLocked) setSelectedTopicId(val);
              }}
              placeholder="Pilih satu mata pelajaran"
              searchPlaceholder="Cari nama mata pelajaran atau tag (multi kata)..."
              required
              disabled={pending || isTopicLocked}
            />
            {isTopicLocked && (
              <p className="text-[11px] text-muted-foreground">Topik otomatis mengikuti mata pelajaran yang sedang dibuka dan tidak dapat diganti.</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="question-prompt" className="text-sm font-semibold">Isi soal</Label>
            <QuestionRichEditor id="question-prompt" field="prompt" label="Isi soal" initialText={question?.prompt ?? ""} initialDocument={question?.promptRich ?? null} disabled={pending} />
            <p className="text-[11px] text-muted-foreground">Maksimal 5.000 karakter. Gunakan RTL untuk paragraf Arab. Periksa format dan rumus yang ditempel sebelum menyimpan.</p>
            <ImageField question={question} slot="prompt" hasImage={Boolean(question?.hasPromptImage)} disabled={pending} />
          </div>
          <RadioGroup asChild name="correctOption" defaultValue={question?.correctOption ?? undefined} required><fieldset className="space-y-3" disabled={pending}>
            <legend className="text-sm font-bold">Pilihan jawaban A–E</legend>
            <p className="text-[12px] leading-5 text-muted-foreground">Setiap pilihan harus memiliki teks atau gambar. Tandai tepat satu jawaban benar.</p>
            {QUESTION_LETTERS.map((letter) => {
              const option = question?.options.find((item) => item.letter === letter);
              return (
                <div key={letter} className="space-y-3 rounded-2xl border border-border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2"><Label htmlFor={`option-${letter}`} className="text-sm font-bold">Pilihan {letter}</Label><Label className="flex items-center gap-2 text-[12px] font-semibold"><RadioGroupItem value={letter} className="accent-primary" /> Jawaban {letter} benar</Label></div>
                  <QuestionRichEditor id={`option-${letter}`} field={`option_${letter}`} label={`Pilihan ${letter}`} initialText={option?.text ?? ""} initialDocument={option?.rich ?? null} disabled={pending} />
                  <ImageField question={question} slot={letter} hasImage={Boolean(option?.hasImage)} disabled={pending} />
                </div>
              );
            })}
          </fieldset></RadioGroup>
          <p className="text-[11px] leading-5 text-muted-foreground">Teks pilihan maksimal 2.000 karakter. Periksa setiap rumus yang ditempel; bentuk yang tidak didukung ditolak. Gambar tetap diunggah lewat file.</p>
          {error && <ErrorNotice error={error} onReload={reload} />}
          <DialogFooter className="mt-5 -mx-4 -mb-4 rounded-b-2xl">
            <Button type="button" variant="outline" disabled={pending} onClick={() => changeOpen(false)}>Batal</Button>
            <Button type="submit" disabled={pending}>
              {pending && <Spinner aria-hidden="true" />}
              {pending ? "Menyimpan..." : "Simpan soal"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function QuestionDetail({ question, onClose }: { question: Question | null; onClose: () => void }) {
  return (
    <Dialog open={question !== null} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className={dialogClass}>
        <DialogHeader><DialogTitle className="text-lg font-bold">Detail soal</DialogTitle><DialogDescription>Kunci jawaban hanya untuk admin. Saat peserta mulai, soal dan kuncinya disalin ke snapshot pengerjaan.</DialogDescription></DialogHeader>
        {question && <div className="space-y-5 py-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary" className="max-w-full break-words">{question.topicName}</Badge>
            {(question.topicTags ?? []).map((tag) => <Badge key={tag} variant="outline" className="rounded-full border-amber-300 bg-amber-50 text-[10px] font-medium text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200">{tag}</Badge>)}
          </div>
          <div><h3 className="text-sm font-bold">Isi soal</h3><div className="mt-2 text-sm"><QuestionRichDisplay document={question.prompt.trim() ? question.promptRich : null} fallback={question.prompt} imageIndex={question.promptImageIndex}
            image={question.hasPromptImage ? <QuestionImage question={question} slot="prompt" alt="Gambar soal" /> : null} /></div></div>
          <div className="space-y-2"><h3 className="text-sm font-bold">Pilihan jawaban</h3>{question.options.map((option) => <div key={option.letter} className="rounded-xl border border-border p-3"><div className="flex items-center gap-2"><span className="text-sm font-bold">{option.letter}.</span>{option.letter === question.correctOption && <Badge className="rounded-full">Jawaban benar</Badge>}</div><div className="mt-1 text-sm"><QuestionRichDisplay document={option.rich} fallback={option.text} /></div>{option.hasImage && <QuestionImage question={question} slot={option.letter} alt={`Gambar pilihan ${option.letter}`} />}</div>)}</div>
        </div>}
        <DialogFooter className="rounded-b-2xl"><Button type="button" variant="outline" onClick={onClose}>Tutup</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteQuestionDialog({
  question,
  onClose,
  onRequestCascade,
}: {
  question: Question | null;
  onClose: () => void;
  onRequestCascade: (question: Question) => void;
}) {
  const router = useRouter();
  const canDevCascade = useCanDevCascadeDelete();
  const [error, setError] = useState<QuestionError>(null);
  const [pending, startTransition] = useTransition();
  function close() { if (!pending) { setError(null); onClose(); } }
  function reload() { setError(null); onClose(); router.refresh(); }
  function remove() {
    if (!question) return;
    const data = new FormData(); data.set("id", question.id); data.set("revision", question.revision);
    setError(null);
    startTransition(async () => {
      try {
        const result = await deleteQuestion(data);
        if (!result.ok) return setError({ message: result.error, reload: result.reload });
        onClose(); toast.success(result.message); router.refresh();
      } catch { setError({ message: "Hasil penghapusan belum dapat dipastikan. Periksa sesi dan koneksi, lalu muat ulang daftar sebelum mencoba lagi.", reload: true }); }
    });
  }
  return (
    <Dialog open={question !== null} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-md" showCloseButton={!pending} onEscapeKeyDown={(event) => { if (pending) event.preventDefault(); }} onInteractOutside={(event) => { if (pending) event.preventDefault(); }}>
        <DialogHeader><DialogTitle className="text-lg font-bold">Hapus soal?</DialogTitle><DialogDescription>Soal ini beserta gambar yang tersimpan akan dihapus permanen. Jika masih direferensikan, penghapusan standar ditolak.</DialogDescription></DialogHeader>
        {error && <ErrorNotice error={error} onReload={reload} />}
        <DialogFooter className="flex-wrap gap-2 rounded-b-2xl">
          <Button type="button" variant="outline" disabled={pending} onClick={close}>Batal</Button>
          {canDevCascade && question && (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => {
                const target = question;
                close();
                onRequestCascade(target);
              }}
              className="border-amber-400 text-amber-800 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-300 dark:hover:bg-amber-950/40"
            >
              Hapus beserta dependensi (Mode Dev)
            </Button>
          )}
          <Button type="button" variant="destructive" disabled={pending} onClick={remove}>
            {pending && <Spinner aria-hidden="true" />}
            {pending ? "Menghapus..." : "Ya, hapus soal"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BatchDeleteDialog({ items, onClose, onDeleted }: { items: { id: string; revision: string }[] | null; onClose: () => void; onDeleted: () => void }) {
  const router = useRouter();
  const canRelease = useCanDevCascadeDelete();
  const [release, setRelease] = useState(false);
  const [error, setError] = useState<QuestionError>(null);
  const [pending, startTransition] = useTransition();
  function close() { if (!pending) { setRelease(false); setError(null); onClose(); } }
  function reload() { setRelease(false); setError(null); onClose(); router.refresh(); }
  function remove() {
    if (!items) return;
    const data = new FormData();
    for (const item of items) { data.append("id", item.id); data.append("revision", item.revision); }
    if (release) data.set("releaseExamLinks", "1");
    setError(null);
    startTransition(async () => {
      try {
        const result = await deleteQuestions(data);
        if (!result.ok) return setError({ message: result.error, reload: result.reload });
        setRelease(false); onClose(); onDeleted(); toast.success(result.message); router.refresh();
      } catch { setError({ message: "Hasil penghapusan belum dapat dipastikan. Periksa sesi dan koneksi, lalu muat ulang daftar sebelum mencoba lagi.", reload: true }); }
    });
  }
  return (
    <Dialog open={items !== null} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-md" showCloseButton={!pending} onEscapeKeyDown={(event) => { if (pending) event.preventDefault(); }} onInteractOutside={(event) => { if (pending) event.preventDefault(); }}>
        <DialogHeader><DialogTitle className="text-lg font-bold">Hapus {items?.length ?? 0} soal terpilih?</DialogTitle><DialogDescription>{release ? "Soal yang dipilih beserta gambarnya akan dihapus permanen, termasuk yang masih dipakai. Relasi di tes dan jadwal dilepas; riwayat pengerjaan siswa tetap tersimpan. Tindakan ini tidak dapat dibatalkan." : "Soal yang dipilih beserta gambarnya akan dihapus permanen. Soal yang masih dipakai di tes atau jadwal ujian akan dilewati."}</DialogDescription></DialogHeader>
        {canRelease && (
          <Label className="flex items-start gap-2 rounded-lg border border-amber-400 p-3 text-sm dark:border-amber-700">
            <FormCheckbox className="mt-1 size-4" checked={release} disabled={pending} onChange={(event) => setRelease(event.target.checked)} />
            <span>Mode Dev: lepaskan juga soal yang masih dipakai tes atau jadwal, lalu hapus</span>
          </Label>
        )}
        {error && <ErrorNotice error={error} onReload={reload} />}
        <DialogFooter className="flex-wrap gap-2 rounded-b-2xl">
          <Button type="button" variant="outline" disabled={pending} onClick={close}>Batal</Button>
          <Button type="button" variant="destructive" disabled={pending} onClick={remove}>
            {pending && <Spinner aria-hidden="true" />}
            {pending ? "Menghapus..." : "Ya, hapus soal terpilih"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TopicDeleteDialog({ topic, total, onClose, onDeleted }: { topic: { id: string; name: string } | null; total: number; onClose: () => void; onDeleted: () => void }) {
  const router = useRouter();
  const canRelease = useCanDevCascadeDelete();
  const [release, setRelease] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<QuestionError>(null);
  const [pending, startTransition] = useTransition();
  const matches = topic !== null && typed.trim() === topic.name;
  function close() { if (!pending) { setTyped(""); setRelease(false); setError(null); onClose(); } }
  function reload() { setTyped(""); setRelease(false); setError(null); onClose(); router.refresh(); }
  function remove() {
    if (!topic || !matches) return;
    const data = new FormData();
    data.set("topicId", topic.id);
    data.set("confirmName", typed.trim());
    if (release) data.set("releaseExamLinks", "1");
    setError(null);
    startTransition(async () => {
      try {
        const result = await deleteTopicQuestions(data);
        if (!result.ok) return setError({ message: result.error, reload: result.reload });
        setTyped(""); setRelease(false); onClose(); onDeleted(); toast.success(result.message); router.refresh();
      } catch { setError({ message: "Hasil penghapusan belum dapat dipastikan. Periksa sesi dan koneksi, lalu muat ulang daftar sebelum mencoba lagi.", reload: true }); }
    });
  }
  return (
    <Dialog open={topic !== null} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-md" showCloseButton={!pending} onEscapeKeyDown={(event) => { if (pending) event.preventDefault(); }} onInteractOutside={(event) => { if (pending) event.preventDefault(); }}>
        <DialogHeader><DialogTitle className="text-lg font-bold">Hapus semua soal mata pelajaran?</DialogTitle><DialogDescription>{release ? `Hingga ${total} soal di ${topic?.name} akan dihapus permanen, termasuk yang masih dipakai. Relasi di tes dan jadwal dilepas; riwayat pengerjaan siswa tetap tersimpan. Tindakan ini tidak dapat dibatalkan.` : `Hingga ${total} soal di ${topic?.name} akan dihapus permanen beserta gambarnya. Soal yang masih dipakai di tes atau jadwal ujian akan dilewati.`}</DialogDescription></DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="confirm-topic-name" className="text-sm font-semibold">Ketik “{topic?.name}” untuk konfirmasi</Label>
          <Input id="confirm-topic-name" value={typed} onChange={(event) => setTyped(event.target.value)} disabled={pending} autoComplete="off" />
        </div>
        {canRelease && (
          <Label className="flex items-start gap-2 rounded-lg border border-amber-400 p-3 text-sm dark:border-amber-700">
            <FormCheckbox className="mt-1 size-4" checked={release} disabled={pending} onChange={(event) => setRelease(event.target.checked)} />
            <span>Mode Dev: lepaskan juga soal yang masih dipakai tes atau jadwal, lalu hapus</span>
          </Label>
        )}
        {error && <ErrorNotice error={error} onReload={reload} />}
        <DialogFooter className="flex-wrap gap-2 rounded-b-2xl">
          <Button type="button" variant="outline" disabled={pending} onClick={close}>Batal</Button>
          <Button type="button" variant="destructive" disabled={pending || !matches} onClick={remove}>
            {pending && <Spinner aria-hidden="true" />}
            {pending ? "Menghapus..." : "Hapus semua soal"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function QuestionManager({
  topics,
  questions,
  initialTopicId = "",
  initialFilterId = "",
  initialQuery = "",
  matching,
  page,
  totalQuestions,
}: {
  topics: QuestionTopicOption[];
  questions: Question[];
  initialTopicId?: string;
  initialFilterId?: string;
  initialQuery?: string;
  matching: number;
  page: number;
  totalQuestions: number;
}) {
  const router = useRouter();
  const isTopicScoped = Boolean(initialTopicId);
  const [query, setQuery] = useState(initialQuery);
  const [topicId, setTopicId] = useState(initialFilterId);
  const [navigating, startNavigation] = useTransition();
  const [selectingAll, startSelectingAll] = useTransition();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Question | null>(null);
  const [viewing, setViewing] = useState<Question | null>(null);
  const [deleting, setDeleting] = useState<Question | null>(null);
  const [cascadeTarget, setCascadeTarget] = useState<Question | null>(null);
  // Pilihan lintas halaman: id -> revisi, agar penghapusan massal tetap diverifikasi terhadap data terbaru.
  const [selected, setSelected] = useState<Map<string, string>>(() => new Map());
  // Kunci filter yang seluruh hasilnya sedang dipilih; null bila pilihan dibuat satu per satu.
  const [allSelectedKey, setAllSelectedKey] = useState<string | null>(null);
  const [batchItems, setBatchItems] = useState<{ id: string; revision: string }[] | null>(null);
  const [topicDeleting, setTopicDeleting] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const timer = searchTimer;
    return () => clearTimeout(timer.current);
  }, []);

  const topicOptions = useMemo<ComboboxOption[]>(
    () =>
      topics.map((t) => ({
        value: t.id,
        label: t.name,
        tags: t.tags ?? [],
        badge: `${t.questionCount ?? 0} soal`,
      })),
    [topics],
  );

  const activeTopicId = isTopicScoped ? initialTopicId : topicId;
  const appliedFilterId = isTopicScoped ? initialTopicId : initialFilterId;
  // Kunci filter yang sedang ditampilkan server; dipakai untuk status "Pilih semua hasil filter".
  const filterKey = `${appliedFilterId}|${initialQuery}`;
  const pages = Math.max(1, Math.ceil(matching / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const selectedTopic = activeTopicId ? topics.find((item) => item.id === activeTopicId) ?? null : null;
  const scopedTotal = isTopicScoped ? (selectedTopic?.questionCount ?? 0) : totalQuestions;
  const headerTotalBadge = isTopicScoped
    ? initialQuery.trim()
      ? `${matching} dari ${scopedTotal} soal`
      : `${scopedTotal} soal`
    : `${matching}${appliedFilterId ? ` dari ${totalQuestions}` : ""} soal`;

  // Filter, pencarian, dan halaman dijalankan di server; URL menjadi sumber kebenarannya.
  function navigate(next: { cari?: string; mapel?: string; halaman?: number }) {
    const params = new URLSearchParams();
    if (isTopicScoped) params.set("topik", initialTopicId);
    const cari = (next.cari ?? query).trim();
    const mapel = next.mapel ?? topicId;
    if (!isTopicScoped && mapel) params.set("mapel", mapel);
    if (cari) params.set("cari", cari);
    if (next.halaman && next.halaman > 1) params.set("halaman", String(next.halaman));
    const search = params.toString();
    startNavigation(() => router.replace(`/data-modul/soal${search ? `?${search}` : ""}`, { scroll: false }));
  }
  function changeSearch(value: string) {
    setQuery(value);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => navigate({ cari: value.trim(), halaman: 1 }), 300);
  }
  function changeTopicFilter(value: string) {
    clearTimeout(searchTimer.current);
    setTopicId(value);
    navigate({ mapel: value, halaman: 1 });
  }

  function openEditor(question: Question | null) { setEditing(question); setEditorOpen(true); }
  const selectedCount = selected.size;
  const overBatchLimit = selectedCount > BATCH_DELETE_MAX;
  const allFilteredSelected = matching > 0 && allSelectedKey === filterKey;
  function toggleQuestion(question: Question) {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(question.id)) next.delete(question.id);
      else next.set(question.id, question.revision);
      return next;
    });
    setAllSelectedKey(null);
  }
  function toggleFiltered() {
    const wasAll = allFilteredSelected;
    // Status centang langsung berubah; daftar id diambil dari server setelahnya.
    setAllSelectedKey(wasAll ? null : filterKey);
    startSelectingAll(async () => {
      const result = await loadQuestionRefsForFilter(activeTopicId, initialQuery);
      if (!result.ok) {
        setAllSelectedKey(wasAll ? filterKey : null);
        toast.error(result.error);
        return;
      }
      setSelected((prev) => {
        const next = new Map(prev);
        for (const item of result.items) {
          if (wasAll) next.delete(item.id);
          else next.set(item.id, item.revision);
        }
        return next;
      });
    });
  }
  function clearSelection() {
    setSelected(new Map());
    setAllSelectedKey(null);
  }
  function openBatchDelete() {
    setBatchItems(Array.from(selected, ([id, revision]) => ({ id, revision })));
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button asChild variant="outline" size="sm" className="">
          <Link href="/data-modul/topik" prefetch={false}>
            <ArrowLeft className="size-4" /> Kembali ke Mata Pelajaran
          </Link>
        </Button>
        {selectedTopic && (
          <Badge variant="secondary" className="rounded-full px-3 py-1 text-xs">
            Mata pelajaran: {formatTopicLabel(selectedTopic)} ({scopedTotal} soal)
          </Badge>
        )}
      </div>

      <Alert className="mb-6 max-w-4xl rounded-2xl border-border bg-accent px-4 py-3 text-accent-foreground dark:bg-accent/40">
        <Info className="size-4 text-primary" /><AlertTitle className="text-[12px] font-bold">Bank soal</AlertTitle><AlertDescription className="mt-0.5 text-[12px] leading-5 text-accent-foreground/80">Satu mata pelajaran, lima pilihan A–E, dan satu jawaban benar. Gunakan <Link href="/data-modul/import-soal" className="font-semibold underline">Import Soal Word</Link> atau <Link href="/data-modul/export-soal" className="font-semibold underline">Export Soal Word</Link> untuk pengelolaan massal.</AlertDescription>
      </Alert>
      {topics.length === 0 && <Alert className="mb-6 max-w-4xl rounded-2xl"><Info className="size-4" /><AlertTitle>Siapkan kategori terlebih dahulu</AlertTitle><AlertDescription>Buka <Link href="/data-modul/topik">Mata Pelajaran</Link> untuk menambah mata pelajaran sebelum membuat soal.</AlertDescription></Alert>}
      <Card className="max-w-5xl gap-0 overflow-visible overflow-x-clip rounded-[18px] bg-card py-0 ring-1 ring-border shadow-[0_8px_30px_rgba(29,58,46,0.035)]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border p-5 sm:px-6">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2.5"><h2 className="text-[15px] font-bold">Daftar soal</h2><Badge variant="secondary" className="rounded-full text-[10px]">{headerTotalBadge}</Badge></div><p className="mt-1 text-[12px] text-muted-foreground">Kelola soal pilihan ganda untuk rancangan dan pelaksanaan tes.</p></div>
          <div className="flex flex-wrap items-center gap-2">{isTopicScoped && scopedTotal > 0 && <Button variant="outline" onClick={() => setTopicDeleting(true)} className="h-10 rounded-xl px-4 font-semibold text-destructive"><Trash2 className="size-4" /> Hapus semua soal</Button>}<Button onClick={() => openEditor(null)} disabled={topics.length === 0} className="h-10 rounded-xl px-4 font-semibold"><Plus className="size-4" /> Tambah soal</Button></div>
        </div>
        <div className={isTopicScoped ? "grid gap-4 border-b border-border px-5 py-4 sm:px-6" : "grid gap-4 border-b border-border px-5 py-4 sm:grid-cols-2 sm:px-6"}>
          <div><Label htmlFor="question-search" className="mb-2 block text-[12px] font-semibold">Cari soal</Label><div className="relative"><Search className="pointer-events-none absolute top-3.5 left-3 size-4 text-muted-foreground" /><Input id="question-search" value={query} maxLength={200} onChange={(event) => changeSearch(event.target.value)} placeholder="Cari teks soal, pilihan, atau tag (multi kata)" className="h-11 rounded-xl pl-9" /></div></div>
          {!isTopicScoped && (
            <div>
              <Label htmlFor="question-filter-topic" className="mb-2 block text-[12px] font-semibold">Filter mata pelajaran</Label>
              <SearchableCombobox
                id="question-filter-topic"
                options={topicOptions}
                value={topicId}
                onChange={changeTopicFilter}
                placeholder={`Semua mata pelajaran (${totalQuestions} soal)`}
                searchPlaceholder="Cari nama mata pelajaran atau tag (multi kata)..."
                emptyOptionLabel={`Semua mata pelajaran (${totalQuestions} soal)`}
                allowClear
              />
            </div>
          )}
          {(query || (!isTopicScoped && topicId)) && <p aria-live="polite" className={`text-[11px] text-muted-foreground${isTopicScoped ? "" : " sm:col-span-2"}`}>{matching} soal ditemukan</p>}
        </div>
        {isTopicScoped && scopedTotal > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3 text-[12px] sm:px-6">
            <div className="flex flex-wrap items-center gap-4">
              <Label className="flex items-center gap-2 font-semibold"><FormCheckbox className="size-4 accent-primary" checked={allFilteredSelected} disabled={matching === 0 || selectingAll} onChange={toggleFiltered} /> Pilih semua hasil filter ({matching})</Label>
              {selectedCount > 0 && <span aria-live="polite" className="text-muted-foreground">{selectedCount} soal dipilih{overBatchLimit ? ` · maksimal ${BATCH_DELETE_MAX} soal per penghapusan` : ""}</span>}
            </div>
            {selectedCount > 0 && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={clearSelection} className="rounded-lg">Batal pilih</Button>
                <Button variant="destructive" size="sm" disabled={overBatchLimit} onClick={openBatchDelete} className="rounded-lg"><Trash2 className="size-3.5" /> Hapus yang dipilih ({selectedCount})</Button>
              </div>
            )}
          </div>
        )}
        {questions.length === 0 ? <div className="flex flex-col items-center px-6 py-12 text-center"><BookOpenCheck className="size-7 text-muted-foreground" /><h3 className="mt-4 text-sm font-bold">{scopedTotal === 0 ? "Belum ada soal" : "Soal tidak ditemukan"}</h3><p className="mt-1.5 text-[12px] leading-6 text-muted-foreground">{scopedTotal === 0 ? "Tambahkan soal pilihan ganda pertama." : isTopicScoped ? "Coba kata kunci lain." : "Coba kata kunci atau mata pelajaran lain."}</p></div> : (
          <ul aria-label="Daftar soal" aria-busy={navigating} className={`divide-y divide-border transition-opacity ${navigating ? "opacity-60" : ""}`}>
            {questions.map((question, idx) => {
              const rowNumber = currentPage * PAGE_SIZE + idx + 1;
              return (
                <li key={question.id} data-question-id={question.id} className="flex min-w-0 flex-col gap-3 p-5 sm:flex-row sm:items-start sm:gap-5 sm:px-6">
                  <div className="flex min-w-0 flex-1 items-start gap-3">{isTopicScoped && <FormCheckbox className="mt-1 size-4 shrink-0 accent-primary" checked={selected.has(question.id)} onChange={() => toggleQuestion(question)} aria-label={`Pilih soal ${question.id}`} />}
                    <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-emerald-700 text-xs font-bold tabular-nums text-white shadow-xs dark:bg-emerald-500 dark:text-slate-950" aria-label={`Nomor ${rowNumber}`}>
                      {rowNumber}.
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary" className="max-w-full break-words">{question.topicName}</Badge>
                        {(question.topicTags ?? []).map((tag) => (
                          <Badge key={tag} variant="outline" className="rounded-full border-amber-300 bg-amber-50 text-[10px] font-medium text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200">{tag}</Badge>
                        ))}
                        {question.hasPromptImage && <span className="flex items-center gap-1 text-[11px] text-muted-foreground"><ImageIcon className="size-3.5" /> Bergambar</span>}
                      </div>
                      <div className="mt-2 max-h-[4.5rem] overflow-hidden break-words text-sm font-semibold">{question.prompt.trim() ? <QuestionRichDisplay document={question.promptRich} fallback={question.prompt} /> : "Soal bergambar tanpa teks"}</div>
                      <p className="mt-1 text-[11px] text-muted-foreground">Kunci: {question.correctOption}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2"><Button variant="outline" size="sm" aria-label={`Lihat soal ${question.id}`} onClick={() => setViewing(question)} className="rounded-lg"><Eye className="size-3.5" /> Lihat</Button><Button variant="outline" size="sm" aria-label={`Ubah soal ${question.id}`} onClick={() => openEditor(question)} className="rounded-lg"><Pencil className="size-3.5" /> Ubah</Button><Button variant="outline" size="sm" aria-label={`Hapus soal ${question.id}`} onClick={() => setDeleting(question)} className="rounded-lg text-destructive hover:text-destructive"><Trash2 className="size-3.5" /> Hapus</Button></div>
                </li>
              );
            })}
          </ul>
        )}
        {pages > 1 && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4 text-[12px] text-muted-foreground sm:px-6"><span>Halaman {currentPage + 1} dari {pages} · {matching} soal</span><div className="flex gap-2"><Button variant="outline" size="sm" disabled={currentPage === 0} onClick={() => navigate({ halaman: currentPage })} aria-label="Halaman sebelumnya"><ChevronLeft className="size-4" /> Sebelumnya</Button><Button variant="outline" size="sm" disabled={currentPage >= pages - 1} onClick={() => navigate({ halaman: currentPage + 2 })} aria-label="Halaman berikutnya">Berikutnya <ChevronRight className="size-4" /></Button></div></div>}
      </Card>
      <QuestionEditor key={`${editing?.id ?? "new"}-${activeTopicId}-${editorOpen}`} question={editing} defaultTopicId={activeTopicId} lockedTopicId={initialTopicId} topicOptions={topicOptions} open={editorOpen} onOpenChange={setEditorOpen} />
      <QuestionDetail question={viewing} onClose={() => setViewing(null)} />
      <DeleteQuestionDialog question={deleting} onClose={() => setDeleting(null)} onRequestCascade={(item) => setCascadeTarget(item)} />
      <BatchDeleteDialog items={batchItems} onClose={() => setBatchItems(null)} onDeleted={clearSelection} />
      <TopicDeleteDialog topic={topicDeleting && selectedTopic ? { id: selectedTopic.id, name: selectedTopic.name } : null} total={scopedTotal} onClose={() => setTopicDeleting(false)} onDeleted={clearSelection} />
      <DevCascadeDeleteDialog
        open={cascadeTarget !== null}
        onOpenChange={(open) => { if (!open) setCascadeTarget(null); }}
        entityType="question"
        entityId={cascadeTarget?.id ?? null}
        entityTitle={cascadeTarget ? `Soal #${cascadeTarget.id} (${formatTopicLabel({ name: cascadeTarget.topicName, tags: cascadeTarget.topicTags })})` : ""}
      />
    </>
  );
}
