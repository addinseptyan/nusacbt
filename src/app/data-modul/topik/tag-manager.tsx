"use client";

import { Label } from "@/components/ui/label";
import { useMemo, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Tags, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { deleteTopicTag, renameTopicTag } from "@/app/data-modul/topik/tag-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { TagUsage } from "@/lib/topic-tags-types";

type Target = { tag: string; count: number; mode: "rename" | "delete" };

export function TagManager({ usage, canManage }: { usage: TagUsage[]; canManage: boolean }) {
  const router = useRouter();
  const [target, setTarget] = useState<Target | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Tag baru yang sama dengan tag lain (tanpa memperhatikan huruf besar-kecil) akan digabung.
  const mergeTarget = useMemo(() => {
    if (!target || target.mode !== "rename") return null;
    const next = draft.trim().toLowerCase();
    if (!next || next === target.tag.toLowerCase()) return null;
    return usage.find((item) => item.tag.toLowerCase() === next) ?? null;
  }, [draft, target, usage]);

  function openRename(item: TagUsage) { setTarget({ tag: item.tag, count: item.count, mode: "rename" }); setDraft(item.tag); setError(null); }
  function openDelete(item: TagUsage) { setTarget({ tag: item.tag, count: item.count, mode: "delete" }); setError(null); }
  function close() { if (!pending) { setTarget(null); setError(null); } }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target) return;
    const data = new FormData();
    data.set("from", target.tag);
    if (target.mode === "rename") data.set("to", draft.trim());
    setError(null);
    startTransition(async () => {
      try {
        const result = target.mode === "rename" ? await renameTopicTag(data) : await deleteTopicTag(data);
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
            Ubah nama tag berlaku ke semua mata pelajaran yang memakainya. Jika nama baru sudah ada, keduanya digabung. Tag yang tidak dipakai mata pelajaran mana pun bisa dihapus.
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
                <span className="break-words rounded-full bg-accent px-3 py-1 text-xs font-bold text-accent-foreground ring-1 ring-border dark:bg-accent/40 dark:text-accent-foreground dark:ring-border">{item.tag}</span>
                <span className="text-xs text-muted-foreground">{item.count} mata pelajaran</span>
              </div>
              {canManage && (
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" aria-label={`Ubah tag ${item.tag}`} onClick={() => openRename(item)}><Pencil className="size-3.5" /> Ubah nama</Button>
                  {item.count === 0 && (
                    <Button type="button" variant="outline" size="sm" aria-label={`Hapus tag ${item.tag}`} onClick={() => openDelete(item)}><Trash2 className="size-3.5" /> Hapus</Button>
                  )}
                </div>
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
                <DialogTitle className="flex items-center gap-2"><Tags className="size-4" aria-hidden="true" /> {target.mode === "rename" ? "Ubah nama tag" : "Hapus tag?"}</DialogTitle>
                <DialogDescription>
                  {target.mode === "rename"
                    ? <>Tag <strong className="break-words text-foreground">{target.tag}</strong> dipakai oleh {target.count} mata pelajaran.</>
                    : <>Tag <strong className="break-words text-foreground">{target.tag}</strong> tidak dipakai mata pelajaran mana pun dan akan dihapus dari daftar.</>}
                </DialogDescription>
              </DialogHeader>
              {target.mode === "rename" && (
                <div className="space-y-2">
                  <Label htmlFor="tag-new-name" className="text-xs font-semibold">Nama tag baru</Label>
                  <Input id="tag-new-name" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={30} disabled={pending} autoFocus />
                  {mergeTarget && <p className="text-xs text-amber-700 dark:text-amber-300">Tag &quot;{mergeTarget.tag}&quot; sudah ada. Keduanya akan digabung.</p>}
                </div>
              )}
              {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
              <DialogFooter className="flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={pending} onClick={close}>Batal</Button>
                <Button type="submit" variant={target.mode === "delete" ? "destructive" : "default"} disabled={pending || (target.mode === "rename" && !draft.trim())}>
                  {pending ? <><Spinner aria-hidden="true" /> Menyimpan...</> : target.mode === "rename" ? "Simpan nama tag" : "Ya, hapus tag"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}
