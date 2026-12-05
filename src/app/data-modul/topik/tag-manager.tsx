"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Tags } from "lucide-react";
import { toast } from "sonner";

import { renameTopicTag } from "@/app/data-modul/topik/tag-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { TagUsage } from "@/lib/topic-tags-types";

type Target = { tag: string; count: number };

export function TagManager({ usage, canManage }: { usage: TagUsage[]; canManage: boolean }) {
  const router = useRouter();
  const [target, setTarget] = useState<Target | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Tag baru yang sama dengan tag lain (tanpa memperhatikan huruf besar-kecil) akan digabung.
  const mergeTarget = useMemo(() => {
    if (!target) return null;
    const next = draft.trim().toLowerCase();
    if (!next || next === target.tag.toLowerCase()) return null;
    return usage.find((item) => item.tag.toLowerCase() === next) ?? null;
  }, [draft, target, usage]);

  function openRename(item: TagUsage) { setTarget({ tag: item.tag, count: item.count }); setDraft(item.tag); setError(null); }
  function close() { if (!pending) { setTarget(null); setError(null); } }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target) return;
    const data = new FormData();
    data.set("from", target.tag);
    data.set("to", draft.trim());
    setError(null);
    startTransition(async () => {
      try {
        const result = await renameTopicTag(data);
        if (!result.ok) return setError(result.error);
        setTarget(null);
        toast.success(result.message);
        router.refresh();
      } catch {
        setError("Hasil perubahan belum dapat dipastikan. Muat ulang daftar tag sebelum mencoba lagi.");
      }
    });
  }

  return (
    <Card className="mt-6 gap-0 rounded-[18px] bg-card py-0 ring-1 ring-border">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5 sm:px-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[15px] font-bold">Daftar tag</h2>
            <Badge variant="secondary" className="rounded-full text-[10px]">{usage.length} tag</Badge>
          </div>
          <p className="mt-1 text-[12px] text-muted-foreground">
            Ubah nama tag berlaku ke semua mata pelajaran yang memakainya. Jika nama baru sudah ada, keduanya digabung.
          </p>
        </div>
      </div>
      {!usage.length ? (
        <p className="p-6 text-sm text-muted-foreground">Belum ada tag. Tag dibuat saat menambah atau mengubah mata pelajaran.</p>
      ) : (
        <ul aria-label="Daftar tag mata pelajaran" className="divide-y divide-border">
          {usage.map((item) => (
            <li key={item.tag.toLowerCase()} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-6">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="break-words rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800 ring-1 ring-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-200 dark:ring-indigo-800">{item.tag}</span>
                <span className="text-xs text-muted-foreground">{item.count} mata pelajaran</span>
              </div>
              {canManage && (
                <Button type="button" variant="outline" size="sm" aria-label={`Ubah tag ${item.tag}`} onClick={() => openRename(item)}><Pencil className="size-3.5" /> Ubah nama</Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {target && (
        <Dialog open onOpenChange={(next) => { if (!next) close(); }}>
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-md" showCloseButton={!pending}>
            <form onSubmit={submit} className="space-y-4">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2"><Tags className="size-4" aria-hidden="true" /> Ubah nama tag</DialogTitle>
                <DialogDescription>
                  Tag <strong className="break-words text-foreground">{target.tag}</strong> dipakai oleh {target.count} mata pelajaran.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <label htmlFor="tag-new-name" className="text-xs font-semibold">Nama tag baru</label>
                <Input id="tag-new-name" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={30} disabled={pending} autoFocus />
                {mergeTarget && <p className="text-xs text-amber-700 dark:text-amber-300">Tag &quot;{mergeTarget.tag}&quot; sudah ada. Keduanya akan digabung.</p>}
              </div>
              {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
              <DialogFooter className="flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={pending} onClick={close}>Batal</Button>
                <Button type="submit" disabled={pending || !draft.trim()}>
                  {pending ? <><Spinner aria-hidden="true" /> Menyimpan...</> : "Simpan nama tag"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}
