import { Label } from "@/components/ui/label";
import { BarChart3, CircleAlert, Info } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AccessDenied } from "@/components/access-denied";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requireAdminAccess } from "@/lib/admin-auth";
import { parseKkm } from "@/lib/followup-report.mjs";

import { FollowUpPermissionDenied, FollowUpSessionExpired, FollowUpSizeExceeded, withFollowUpSnapshot } from "./followup-data";
import { FollowUpView } from "./follow-up-view";
import { FormSelect } from "@/components/form-select";

export const metadata = { title: "Susulan & Remidi", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const field = "h-10 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm";

export default async function FollowUpPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { allowed } = await requireAdminAccess("reports.view");
  if (!allowed) return <AccessDenied section="Laporan" title="Susulan & Remidi" />;

  const raw = await searchParams;
  const periodParam = first(raw.periode) ?? null;
  const kkmInput = raw.kkm === undefined ? "75" : (first(raw.kkm) ?? "");
  const kkm = parseKkm(kkmInput);
  const kkmValue = kkm.ok ? kkm.value : null;

  let data;
  try {
    data = await withFollowUpSnapshot(periodParam, kkmValue, (result) => result);
  } catch (error) {
    if (error instanceof FollowUpSessionExpired) redirect("/login");
    if (error instanceof FollowUpPermissionDenied) return <AccessDenied section="Laporan" title="Susulan & Remidi" />;
    const message = error instanceof FollowUpSizeExceeded
      ? error.message
      : "Rekap belum dapat dibuat. Periksa PostgreSQL dan migrasi terbaru.";
    return (
      <div className="mx-auto w-full max-w-[1500px] px-4 pt-7 pb-12 sm:px-7 lg:px-9">
        <h1 className="text-2xl font-bold">Susulan & Remidi</h1>
        <Alert variant="destructive" className="mt-5"><CircleAlert className="size-4" /><AlertDescription>{message}</AlertDescription></Alert>
      </div>
    );
  }

  const { periods, period } = data;
  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pt-7 pb-12 sm:px-7 lg:px-9 lg:pt-9">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
            <BarChart3 className="size-5" />
          </span>
          <div>
            <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Laporan</p>
            <h1 className="mt-1 text-[26px] font-bold tracking-tight sm:text-[30px]">Susulan & Remidi</h1>
            <p className="mt-2 text-[13px] text-muted-foreground">
              Daftar siswa per periode yang akan mengikuti susulan atau remidi. Susulan untuk siswa yang belum ikut reguler; remidi untuk siswa dengan nilai akhir di bawah KKM.
            </p>
          </div>
        </div>
        <Button asChild variant="outline" className=""><Link href="/laporan/rekap" prefetch={false}>Rekap Hasil Tes</Link></Button>
      </div>

      <Alert className="mb-5"><Info className="size-4" /><AlertTitle>Cara membaca rekap</AlertTitle>
        <AlertDescription className="text-xs leading-5">
          Rekap ini dihitung per periode. Tes yang belum dirilis tidak masuk. KKM diisi manual untuk rekap ini dan tidak disimpan di sistem.
        </AlertDescription>
      </Alert>

      <Card className="mb-5 gap-0 rounded-[20px] p-5">
        <form method="get" action="/laporan/rekap/susulan-remidi" className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_auto]">
          <div>
            <Label htmlFor="follow-up-period" className="mb-1 block text-xs font-semibold">Periode</Label>
            <FormSelect id="follow-up-period" name="periode" defaultValue={period?.id ?? ""} className={field}>
              {periods.map((p) => <option key={p.id} value={p.id}>{p.name}{p.isActive ? " (aktif)" : ""}</option>)}
            </FormSelect>
          </div>
          <div>
            <Label htmlFor="follow-up-kkm" className="mb-1 block text-xs font-semibold">KKM</Label>
            <input id="follow-up-kkm" name="kkm" inputMode="decimal" placeholder="mis. 75" defaultValue={kkmInput} className={field} />
          </div>
          <Button type="submit" className="">Tampilkan</Button>
        </form>
        <p className="mt-3 text-xs text-muted-foreground">KKM hanya dipakai untuk rekap ini dan tidak disimpan.</p>
        {!kkm.ok && <Alert variant="destructive" className="mt-4"><CircleAlert className="size-4" /><AlertDescription>{kkm.error}</AlertDescription></Alert>}
        {kkm.ok && kkm.value === null && <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">KKM belum diisi, sehingga daftar remidi belum ditampilkan.</p>}
      </Card>

      {!period ? (
        <p className="p-6 text-sm text-muted-foreground">Belum ada periode ujian.</p>
      ) : (
        <FollowUpView
          periodName={period.name}
          periodId={period.id}
          tests={data.tests}
          kkm={kkmValue}
          belum={data.report.belum}
          susulan={data.report.susulan}
          remidi={data.report.remidi}
        />
      )}
    </div>
  );
}
