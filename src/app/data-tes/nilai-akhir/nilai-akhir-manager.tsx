"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { AlertTriangle, CircleAlert, Info } from "lucide-react";
import { toast } from "sonner";

import { changeMethodsInBulk, finalizeGradesInBulk, type BulkTestResult } from "@/app/data-tes/nilai-akhir/actions";
import type { OverviewTest } from "@/app/data-tes/nilai-akhir/nilai-akhir-data";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FINAL_GRADE_STATUS_LABEL, type FinalGradeTestStatus } from "@/lib/final-grade-overview.mjs";

// Kelas status mengikuti pratinjau yang disetujui (emerald, sky, amber, muted, primary).
const STATUS_CLASS: Record<FinalGradeTestStatus, string> = {
  siap: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
  sebagian: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300",
  tinjau: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
  belum: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
  kosong: "text-muted-foreground",
  sudah: "bg-primary text-primary-foreground",
};
const METHOD_LABEL = { highest: "Tertinggi", average: "Rata-rata" } as const;
const detailUrl = (id: string) => `/data-tes/nilai-akhir/${id}`;
const needsReview = (t: OverviewTest) => t.status === "tinjau" || t.status === "belum";

export function NilaiAkhirManager({ tests }: { tests: OverviewTest[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | FinalGradeTestStatus>("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [methodOpen, setMethodOpen] = useState(false);
  const [methodTarget, setMethodTarget] = useState<"highest" | "average">("highest");
  const [lastSkipped, setLastSkipped] = useState<OverviewTest[]>([]);
  const [pending, startTransition] = useTransition();
  const toastShown = useRef(false);

  const review = tests.filter(needsReview);
  const shown = tests.filter((t) => (!query || t.name.toLowerCase().includes(query.toLowerCase())) && (!statusFilter || t.status === statusFilter));
  const shownEligible = shown.filter((t) => t.eligible).map((t) => t.id);
  const allShownSelected = shownEligible.length > 0 && shownEligible.every((id) => selected.includes(id));
  const chosen = tests.filter((t) => selected.includes(t.id));
  const chosenEligible = chosen.filter((t) => t.eligible);
  const totalPart = chosenEligible.reduce((sum, t) => sum + t.pending, 0);
  // Ubah metode massal: tes yang sudah punya nilai ditetapkan dilewati; tes dengan metode tujuan dibiarkan.
  const methodSkipped = chosen.filter((t) => t.finalized > 0);
  const methodChange = chosen.filter((t) => t.finalized === 0 && t.method !== methodTarget);
  const methodSame = chosen.filter((t) => t.finalized === 0 && t.method === methodTarget);

  // Notifikasi saat halaman dibuka: tes yang perlu ditinjau.
  useEffect(() => {
    if (toastShown.current) return;
    toastShown.current = true;
    if (review.length) {
      toast.warning(`${review.length} tes perlu ditinjau`, { description: review.map((t) => t.name).join(", ") + ". Tes ini dilewati saat penetapan massal.", duration: 9000 });
    }
    // Hanya saat pertama dibuka.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }
  function toggleAll() {
    setSelected((prev) => (allShownSelected ? prev.filter((id) => !shownEligible.includes(id)) : Array.from(new Set([...prev, ...shownEligible]))));
  }

  function openMethod() {
    // Metode tujuan default: kebalikan dari tes pertama yang dipilih.
    setMethodTarget(chosen[0] ? (chosen[0].method === "highest" ? "average" : "highest") : "highest");
    setMethodOpen(true);
  }

  function confirmMethod() {
    const form = new FormData();
    form.set("targetMethod", methodTarget);
    // Semua tes yang dipilih dikirim; server yang memutuskan dilewati atau diubah.
    chosen.forEach((t) => { form.append("testId", t.id); form.append("expectedRevision", t.methodRevision); });
    startTransition(async () => {
      const response = await changeMethodsInBulk(form);
      setMethodOpen(false);
      if (!response.ok) {
        toast.error(response.error);
        return;
      }
      const changed = response.tests.filter((r) => r.outcome === "diubah");
      const failed = response.tests.filter((r) => r.outcome === "gagal");
      const skipped = response.tests.filter((r) => r.outcome === "dilewati");
      setSelected([]);
      if (changed.length) toast.success(`Metode ${changed.length} tes diubah ke ${METHOD_LABEL[methodTarget]}`, { description: changed.map((r) => r.testName).join(", ") });
      if (failed.length) toast.error(`${failed.length} tes gagal diubah`, { description: failed.map((r) => `${r.testName}: ${r.detail}`).join(" · "), duration: 12000 });
      if (skipped.length) toast.warning(`${skipped.length} tes dilewati`, { description: skipped.map((r) => `${r.testName}: ${r.detail}`).join(" · "), duration: 12000 });
      router.refresh();
    });
  }

  function confirm() {
    const form = new FormData();
    chosenEligible.forEach((t) => form.append("testId", t.id));
    startTransition(async () => {
      const response = await finalizeGradesInBulk(form);
      setConfirmOpen(false);
      if (!response.ok) {
        toast.error(response.error);
        return;
      }
      const results: BulkTestResult[] = response.tests;
      const applied = results.filter((r) => r.outcome === "ditetapkan" && r.applied > 0);
      // Tes yang perlu ditinjau selalu dilewati dan disebut lagi setelah penetapan, seperti pada pratinjau.
      const skippedIds = new Set([...review.map((t) => t.id), ...results.filter((r) => r.outcome === "dilewati").map((r) => r.testId)]);
      const skipped = tests.filter((t) => skippedIds.has(t.id) && !applied.some((a) => a.testId === t.id));
      const appliedCount = applied.reduce((sum, r) => sum + r.applied, 0);
      setSelected([]);
      setLastSkipped(skipped);
      if (appliedCount) toast.success(`${appliedCount} peserta ditetapkan`, { description: applied.map((r) => r.testName).join(", ") });
      if (skipped.length) toast.warning(`${skipped.length} tes dilewati dan perlu ditinjau`, { description: skipped.map((t) => `${t.name}: ${t.detail}`).join(" · "), duration: 12000 });
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      {review.length > 0 && (
        <Alert variant="destructive" role="alert">
          <AlertTriangle className="size-4" />
          <AlertTitle>{review.length} tes perlu ditinjau sebelum bisa ditetapkan</AlertTitle>
          <AlertDescription>
            <ul className="mt-2 space-y-1">
              {review.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-x-2 text-xs">
                  <strong>{t.name}</strong> · {t.detail}{t.multiNames.length > 0 && `: ${t.multiNames.join(", ")}`}
                  <Link href={detailUrl(t.id)} className="font-semibold underline underline-offset-2">Tinjau di detail tes</Link>
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {lastSkipped.length > 0 && (
        <Alert role="status">
          <CircleAlert className="size-4" />
          <AlertTitle>Penetapan terakhir melewati {lastSkipped.length} tes</AlertTitle>
          <AlertDescription className="text-xs">{lastSkipped.map((t) => t.name).join(", ")}. Tinjau tes ini satu per satu di detailnya.</AlertDescription>
        </Alert>
      )}

      <Alert>
        <Info className="size-4" />
        <AlertTitle>Cara kerja penetapan massal</AlertTitle>
        <AlertDescription className="text-xs leading-5">
          Nilai dihitung dengan metode tiap tes (tertinggi atau rata-rata), sama seperti penetapan satu per satu. Pilih semua tes yang siap atau pilih beberapa saja. Izin ulang yang belum digunakan ikut dicabut, seperti pada penetapan satu per satu.
        </AlertDescription>
      </Alert>

      <Card className="gap-0 overflow-hidden rounded-[20px] py-0">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b p-5">
          <div>
            <h2 className="font-bold">Daftar tes <Badge variant="secondary">{tests.length} tes</Badge></h2>
            <p className="mt-1 text-xs text-muted-foreground">Pilih semua hanya memilih tes yang siap ditetapkan. Tes lain tidak bisa dipilih.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="rounded-full">{selected.length} tes dipilih</Badge>
            <Button type="button" variant="outline" disabled={chosenEligible.length === 0 || pending} onClick={openMethod} className="rounded-xl">
              Ubah metode{chosenEligible.length ? ` (${chosenEligible.length} tes)` : ""}
            </Button>
            <Button type="button" disabled={chosenEligible.length === 0 || pending} onClick={() => setConfirmOpen(true)} className="rounded-xl">
              Tetapkan nilai akhir{chosenEligible.length ? ` (${chosenEligible.length} tes)` : ""}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-b p-4">
          <input type="search" aria-label="Cari tes" placeholder="Cari nama tes" value={query} onChange={(e) => setQuery(e.target.value)}
            className="h-10 w-full max-w-xs min-w-0 rounded-lg border border-input bg-background px-3 text-sm" />
          <select aria-label="Filter status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "" | FinalGradeTestStatus)}
            className="h-10 min-w-0 rounded-lg border border-input bg-background px-3 text-sm">
            <option value="">Semua status</option>
            {(Object.keys(FINAL_GRADE_STATUS_LABEL) as FinalGradeTestStatus[]).map((s) => <option key={s} value={s}>{FINAL_GRADE_STATUS_LABEL[s]}</option>)}
          </select>
        </div>

        {tests.length === 0 ? (
          <p className="p-7 text-sm text-muted-foreground">Belum ada tes. Buat tes di Data Tes → Daftar Tes.</p>
        ) : shown.length === 0 ? (
          <p className="p-7 text-sm text-muted-foreground">Tidak ada tes yang cocok dengan filter.</p>
        ) : (
          <div className="overflow-x-auto">
            <table aria-label="Daftar tes nilai akhir" className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="w-12 p-3">
                    <input type="checkbox" aria-label="Pilih semua tes yang siap" checked={allShownSelected} disabled={shownEligible.length === 0 || pending}
                      onChange={toggleAll} className="size-4 accent-primary" />
                  </th>
                  <th scope="col" className="p-3 text-left">Tes</th>
                  <th scope="col" className="p-3 text-left">Metode</th>
                  <th scope="col" className="p-3 text-left">Peserta</th>
                  <th scope="col" className="whitespace-nowrap p-3 text-left">Status nilai akhir</th>
                  <th scope="col" className="p-3 text-left">Keterangan</th>
                  <th scope="col" className="p-3 text-left">Tindakan</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((t) => (
                  <tr key={t.id} className="border-t align-top">
                    <td className="p-3">
                      <input type="checkbox" aria-label={`Pilih ${t.name}`} disabled={!t.eligible || pending} checked={selected.includes(t.id)}
                        onChange={() => toggle(t.id)} className="size-4 accent-primary disabled:opacity-40" />
                    </td>
                    <td className="min-w-[180px] p-3"><p className="font-semibold">{t.name}</p><p className="text-xs text-muted-foreground">{t.periodName}</p></td>
                    <td className="p-3">{METHOD_LABEL[t.method]}</td>
                    <td className="p-3 tabular-nums">{t.participants} peserta<p className="text-xs text-muted-foreground">{t.finalized} sudah ditetapkan</p></td>
                    <td className="p-3"><span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_CLASS[t.status]} ${t.status === "sudah" ? "border-transparent" : ""}`}>{t.label}</span></td>
                    <td className="p-3 text-xs text-muted-foreground">{t.detail}</td>
                    <td className="p-3">
                      <Link href={detailUrl(t.id)} aria-label={`Kelola nilai ${t.name}`} className="inline-flex h-8 items-center whitespace-nowrap rounded-lg border border-input bg-background px-3 text-xs font-semibold hover:bg-muted">Kelola nilai</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Dialog open={methodOpen} onOpenChange={(open) => !pending && setMethodOpen(open)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Ubah metode {chosen.length} tes?</DialogTitle>
            <DialogDescription>Pilih metode tujuan untuk semua tes yang dipilih. Setiap tes dihitung dengan revisinya sendiri.</DialogDescription>
          </DialogHeader>
          <fieldset className="grid grid-cols-2 gap-2">
            <legend className="mb-2 text-xs font-semibold">Metode tujuan</legend>
            {(["highest", "average"] as const).map((m) => {
              const checked = methodTarget === m;
              return (
                <label key={m} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm transition-colors ${
                  checked ? "border-emerald-600 bg-emerald-50/70 font-semibold text-emerald-950 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-100" : "border-border bg-background hover:bg-muted/40"
                }`}>
                  <input type="radio" name="method-target" value={m} checked={checked} onChange={() => setMethodTarget(m)} className="sr-only" />
                  <span aria-hidden="true" className={`flex size-4 shrink-0 items-center justify-center rounded-full border ${checked ? "border-emerald-600 dark:border-emerald-400" : "border-muted-foreground/50"}`}>
                    {checked && <span className="size-2 rounded-full bg-emerald-600 dark:bg-emerald-400" />}
                  </span>
                  <span>{METHOD_LABEL[m]}</span>
                </label>
              );
            })}
          </fieldset>
          <ul className="max-h-60 space-y-2 overflow-y-auto rounded-xl border bg-muted/30 p-3 text-sm">
            {chosen.map((t) => (
              <li key={t.id} className="rounded-lg border bg-background p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold">{t.name}</span>
                  <span className="text-xs text-muted-foreground">{t.participants} peserta</span>
                </div>
                <p className="mt-1 text-xs">
                  {t.finalized > 0 ? (
                    <span className="text-amber-800 dark:text-amber-300">Dilewati: {t.finalized} peserta sudah ditetapkan. Ubah metodenya di detail tes.</span>
                  ) : t.method === methodTarget ? (
                    <span className="text-muted-foreground">Tidak berubah, sudah {METHOD_LABEL[t.method]}</span>
                  ) : (
                    <span>{METHOD_LABEL[t.method]} → <strong>{METHOD_LABEL[methodTarget]}</strong> · {t.participants} peserta</span>
                  )}
                </p>
              </li>
            ))}
          </ul>
          <Alert role="note"><Info className="size-4" /><AlertTitle>{methodChange.length} tes akan berubah ke {METHOD_LABEL[methodTarget]}</AlertTitle>
            <AlertDescription className="text-xs leading-5">Setiap tes dihitung dengan revisi metodenya sendiri. Tes yang sudah punya nilai ditetapkan tidak ikut diubah dan dilewati.</AlertDescription>
          </Alert>
          {methodSkipped.length > 0 && (
            <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              {methodSkipped.length} tes dilewati karena sudah punya nilai ditetapkan.{methodSame.length > 0 && ` ${methodSame.length} tes sudah memakai metode ini.`}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setMethodOpen(false)} disabled={pending}>Batal</Button>
            <Button type="button" onClick={confirmMethod} disabled={pending || methodChange.length === 0}>Ya, ubah metode</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmOpen} onOpenChange={(open) => !pending && setConfirmOpen(open)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Tetapkan nilai akhir {chosenEligible.length} tes?</DialogTitle>
            <DialogDescription>Nilai dihitung dari pengerjaan selesai. Tes yang dipilih tapi tidak siap otomatis dilewati.</DialogDescription>
          </DialogHeader>
          <ul className="max-h-60 space-y-2 overflow-y-auto text-sm">
            {chosenEligible.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <span className="font-semibold">{t.name}</span>
                <span className="text-xs text-muted-foreground">Metode {METHOD_LABEL[t.method]} · {t.pending} peserta</span>
              </li>
            ))}
          </ul>
          <p className="text-xs leading-5 text-muted-foreground">Total {totalPart} peserta akan ditetapkan. Izin ulang yang belum digunakan pada tes tersebut akan dicabut, seperti pada penetapan satu per satu.</p>
          {chosen.length > chosenEligible.length && (
            <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              {chosen.length - chosenEligible.length} tes yang dipilih tidak siap dan akan dilewati.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)} disabled={pending}>Batal</Button>
            <Button type="button" onClick={confirm} disabled={pending || chosenEligible.length === 0}>Ya, tetapkan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
