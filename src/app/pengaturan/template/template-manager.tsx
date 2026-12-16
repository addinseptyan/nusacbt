"use client";

import { Download, FileSpreadsheet, FileText, Star, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { activateTemplateAction, deleteTemplateAction, uploadTemplateAction } from "@/app/pengaturan/template/actions";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { TemplateKind, TemplateVersion } from "@/lib/template-library-service";
import { FormCheckbox } from "@/components/form-checkbox";

const KIND_META: Record<TemplateKind, { title: string; accept: string; extension: string; icon: typeof FileText; hint: string }> = {
  soal: {
    title: "Template Soal (Word)",
    accept: ".docx",
    extension: ".docx",
    icon: FileText,
    hint: "Dipakai di Impor Soal Word. Unduhan publik selalu memberikan versi yang aktif.",
  },
  peserta: {
    title: "Template Peserta (Excel)",
    accept: ".xlsx",
    extension: ".xlsx",
    icon: FileSpreadsheet,
    hint: "Dipakai di Impor Data Peserta. Unduhan publik selalu memberikan versi yang aktif.",
  },
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" });
}

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function TemplateManager({ soal, peserta }: { soal: TemplateVersion[]; peserta: TemplateVersion[] }) {
  return (
    <div className="mt-6 grid gap-6 xl:grid-cols-2">
      <TemplateKindCard kind="soal" versions={soal} />
      <TemplateKindCard kind="peserta" versions={peserta} />
    </div>
  );
}

function TemplateKindCard({ kind, versions }: { kind: TemplateKind; versions: TemplateVersion[] }) {
  const meta = KIND_META[kind];
  const Icon = meta.icon;
  const active = versions.find((version) => version.isActive);
  return (
    <Card className="rounded-[18px] p-5 shadow-[0_8px_30px_rgba(29,58,46,0.035)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon className="size-5" />
          </span>
          <div>
            <h2 className="text-base font-bold">{meta.title}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">{meta.hint}</p>
          </div>
        </div>
        <UploadDialog kind={kind} accept={meta.accept} />
      </div>

      <div className="mt-4 rounded-xl bg-muted/50 p-3 text-sm">
        {active ? (
          <p>
            <span className="font-semibold">Versi aktif:</span> {active.versionNo} · {active.fileName}
            <span className="block text-xs text-muted-foreground">
              {formatDate(active.uploadedAt)} · {active.uploadedBy ?? "Bawaan aplikasi"}
              {active.note ? ` · ${active.note}` : ""}
            </span>
          </p>
        ) : (
          <p className="text-muted-foreground">Belum ada versi aktif.</p>
        )}
        {active ? (
          <Button asChild size="sm" className="mt-3 h-8 rounded-lg">
            <Link href={`/api/templates/${kind}`} download>
              <Download className="size-3.5" /> Unduh versi aktif
            </Link>
          </Button>
        ) : null}
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="py-2 pr-3 font-semibold">Versi</th>
              <th className="py-2 pr-3 font-semibold">File</th>
              <th className="py-2 pr-3 font-semibold">Ukuran</th>
              <th className="py-2 pr-3 font-semibold">Diunggah</th>
              <th className="py-2 pr-3 font-semibold">Status</th>
              <th className="py-2 pr-3 font-semibold">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((version) => (
              <VersionRow key={version.id} version={version} />
            ))}
            {versions.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-4 text-center text-muted-foreground">Belum ada versi.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function VersionRow({ version }: { version: TemplateVersion }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<{ ok: boolean; message?: string; error?: string }>) {
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        toast.success(result.message ?? "Berhasil.");
        router.refresh();
      } else {
        toast.error(result.error ?? "Tindakan gagal.");
      }
    });
  }

  return (
    <tr className="border-b last:border-0">
      <td className="py-2.5 pr-3 font-semibold">v{version.versionNo}</td>
      <td className="max-w-[220px] py-2.5 pr-3">
        <span className="block truncate" title={version.fileName}>{version.fileName}</span>
        {version.note ? <span className="block truncate text-xs text-muted-foreground" title={version.note}>{version.note}</span> : null}
      </td>
      <td className="py-2.5 pr-3 whitespace-nowrap">{formatSize(version.sizeBytes)}</td>
      <td className="py-2.5 pr-3 whitespace-nowrap">
        {formatDate(version.uploadedAt)}
        <span className="block text-xs text-muted-foreground">{version.uploadedBy ?? "Bawaan aplikasi"}</span>
      </td>
      <td className="py-2.5 pr-3">
        {version.isActive ? <Badge className="rounded-full">Aktif</Badge> : <Badge variant="outline" className="rounded-full">Tidak aktif</Badge>}
      </td>
      <td className="py-2.5 pr-3">
        <div className="flex flex-wrap gap-1.5">
          <Button asChild variant="outline" size="sm" className="h-7 rounded-lg px-2 text-xs">
            <a href={`/api/admin/templates/${version.id}`} download>
              <Download className="size-3" /> Unduh
            </a>
          </Button>
          {!version.isActive ? (
            <Button
              variant="outline"
              size="sm"
              className="h-7 rounded-lg px-2 text-xs"
              disabled={pending}
              onClick={() => run(() => activateTemplateAction(version.id))}
            >
              <Star className="size-3" /> Jadikan aktif
            </Button>
          ) : null}
          {!version.isActive ? (
            <>
            <Button
              variant="outline"
              size="sm"
              className="h-7 rounded-lg px-2 text-xs text-destructive"
              disabled={pending}
              onClick={() => setConfirmOpen(true)}
            >
              <Trash2 className="size-3" /> Hapus
            </Button>
            <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Hapus versi {version.versionNo}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {version.fileName} akan dihapus. Tindakan ini tidak dapat dibatalkan.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel className="rounded-xl">Batal</AlertDialogCancel>
                  <AlertDialogAction
                    className="rounded-xl bg-destructive text-white hover:bg-destructive/90"
                    onClick={() => run(() => deleteTemplateAction(version.id))}
                  >
                    Ya, hapus
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            </>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

function UploadDialog({ kind, accept }: { kind: TemplateKind; accept: string }) {
  const meta = KIND_META[kind];
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const fileId = useId();
  const noteId = useId();
  const activateId = useId();

  function submit(formData: FormData) {
    formData.set("kind", kind);
    formData.set("activate", formData.get("activate") === "on" ? "1" : "0");
    startTransition(async () => {
      const result = await uploadTemplateAction(formData);
      if (result.ok) {
        toast.success(result.message);
        setOpen(false);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button size="sm" className="h-9 rounded-xl">
          <Upload className="size-4" /> Unggah versi baru
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Unggah versi baru {meta.title.toLowerCase()}</DialogTitle>
          <DialogDescription>
            File harus {meta.extension} asli dan maksimal 5 MB. Versi yang diunggah tidak mengubah soal atau data peserta yang sudah ada.
          </DialogDescription>
        </DialogHeader>
        <form action={submit} className="grid gap-4">
          <div className="grid gap-1.5">
            <label htmlFor={fileId} className="text-sm font-semibold">File {meta.extension}</label>
            <Input id={fileId} name="file" type="file" accept={accept} required disabled={pending} />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={noteId} className="text-sm font-semibold">Catatan (opsional)</label>
            <Input id={noteId} name="note" maxLength={300} placeholder="Contoh: menambah kolom kelas" disabled={pending} />
          </div>
          <label htmlFor={activateId} className="flex items-center gap-2 text-sm">
            <FormCheckbox id={activateId} name="activate" defaultChecked className="size-4" disabled={pending} />
            Jadikan versi aktif setelah diunggah
          </label>
          <DialogFooter>
            <Button type="submit" disabled={pending} className="rounded-xl">
              {pending ? "Mengunggah..." : "Unggah"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
