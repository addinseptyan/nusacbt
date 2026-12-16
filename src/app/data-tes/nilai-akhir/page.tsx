import { Award, CircleAlert } from "lucide-react";

import { loadFinalGradeOverview, type OverviewTest } from "@/app/data-tes/nilai-akhir/nilai-akhir-data";
import { NilaiAkhirManager } from "@/app/data-tes/nilai-akhir/nilai-akhir-manager";
import { AccessDenied } from "@/components/access-denied";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requireAdminAccess } from "@/lib/admin-auth";

export const metadata = { title: "Nilai Akhir", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function NilaiAkhirPage() {
  const { allowed } = await requireAdminAccess("grading_overrides.manage");
  if (!allowed) return <AccessDenied section="Data tes" title="Nilai Akhir" />;

  let tests: OverviewTest[];
  try {
    tests = await loadFinalGradeOverview();
  } catch {
    return (
      <div className="mx-auto w-full max-w-[1500px] px-4 pb-12 pt-7 sm:px-7 lg:px-9 lg:pt-9">
        <h1 className="text-2xl font-bold">Nilai Akhir</h1>
        <Alert variant="destructive" className="mt-5">
          <CircleAlert className="size-4" />
          <AlertTitle>Nilai akhir belum dapat dimuat</AlertTitle>
          <AlertDescription>Periksa PostgreSQL dan migrasi terbaru, lalu muat ulang.</AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-12 pt-7 sm:px-7 lg:px-9 lg:pt-9">
      <div className="mb-6 flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
          <Award className="size-5" />
        </span>
        <div>
          <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Data tes</p>
          <h1 className="mt-1 text-[26px] leading-tight font-bold tracking-tight sm:text-[30px]">Nilai Akhir</h1>
          <p className="mt-2 max-w-3xl text-[13px] leading-6 text-muted-foreground">
            Tetapkan nilai akhir banyak tes sekaligus. Tes yang punya peserta dengan lebih dari satu nilai atau masih punya pengerjaan belum selesai dilewati, lalu ditinjau di detail tiap tes.
          </p>
        </div>
      </div>
      <NilaiAkhirManager tests={tests} />
    </div>
  );
}
