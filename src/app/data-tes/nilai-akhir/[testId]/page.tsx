import { Award, CircleAlert } from "lucide-react";
import { notFound, redirect } from "next/navigation";

import { FinalGradeRecovery } from "@/app/data-tes/nilai-akhir/final-grade-recovery";
import { FinalGradeDetail } from "@/app/data-tes/nilai-akhir/final-grade-detail";
import { FinalGradePermissionDenied, FinalGradeSessionExpired, loadFinalGradeTestPage } from "@/app/data-tes/nilai-akhir/detail-data";
import { AccessDenied } from "@/components/access-denied";
import { BackLink } from "@/components/back-link";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requireAdminAccess } from "@/lib/admin-auth";

export const metadata = { title: "Detail Nilai Akhir", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

export default async function NilaiAkhirDetailPage({ params, searchParams }: { params: Promise<{ testId: string }>; searchParams: Promise<Search> }) {
  const { allowed } = await requireAdminAccess("grading_overrides.manage");
  if (!allowed) return <AccessDenied section="Data tes" title="Nilai Akhir" />;

  const { testId } = await params;
  if (!/^[1-9]\d{0,18}$/.test(testId)) notFound();
  const rawPage = (await searchParams).halaman;
  const requested = typeof rawPage === "string" && /^[1-9]\d{0,5}$/.test(rawPage) ? Number(rawPage) : 1;

  let detail;
  try {
    detail = await loadFinalGradeTestPage(testId, requested);
  } catch (error) {
    if (error instanceof FinalGradeSessionExpired) redirect("/login");
    if (error instanceof FinalGradePermissionDenied) return <AccessDenied section="Data tes" title="Nilai Akhir" />;
    return (
      <div className="mx-auto w-full max-w-[1500px] px-4 pb-12 pt-7 sm:px-7 lg:px-9 lg:pt-9">
        <BackLink href="/data-tes/nilai-akhir">Kembali ke Nilai Akhir</BackLink>
        <Alert variant="destructive" className="mt-5">
          <CircleAlert className="size-4" />
          <AlertTitle>Nilai akhir belum dapat dimuat</AlertTitle>
          <AlertDescription>Periksa PostgreSQL dan migrasi terbaru, lalu muat ulang.</AlertDescription>
        </Alert>
      </div>
    );
  }
  if (!detail) notFound();

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-12 pt-7 sm:px-7 lg:px-9 lg:pt-9">
      <BackLink href="/data-tes/nilai-akhir">Kembali ke Nilai Akhir</BackLink>
      <div className="mt-5 mb-6 flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
          <Award className="size-5" />
        </span>
        <div>
          <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Nilai Akhir · {detail.test.period}</p>
          <h1 className="mt-1 text-[26px] leading-tight font-bold tracking-tight sm:text-[30px]">{detail.test.name}</h1>
          <p className="mt-2 max-w-3xl text-[13px] leading-6 text-muted-foreground">Tetapkan nilai akhir peserta satu per satu. Metode penilaian berlaku untuk seluruh peserta di tes ini.</p>
        </div>
      </div>
      <div className="mb-5"><FinalGradeRecovery /></div>
      <FinalGradeDetail test={detail.test} data={detail.data} />
    </div>
  );
}
