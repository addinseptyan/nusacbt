import { BarChart3, ChevronLeft, ChevronRight, CircleAlert, Download, Info } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccessDenied } from "@/components/access-denied";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requireAdminAccess } from "@/lib/admin-auth";
import { matrixSearchParams, parseMatrixFilters, type MatrixFilters } from "@/lib/matrix-report-filter.mjs";
import { MATRIX_MAX_ATTEMPTS, MATRIX_MAX_STUDENTS, MATRIX_MAX_TESTS, MATRIX_PAGE_SIZE, MatrixPermissionDenied, MatrixSessionExpired, withMatrixSnapshot, type MatrixData } from "./matrix-data";
import { MatrixReportTable } from "./matrix-report-table";
import { MatrixFilterBar } from "./matrix-filter-bar";
import { ExcelExportDialog } from "@/components/excel-export-dialog";

export const metadata = { title:"Rekap Hasil Tes",robots:{index:false,follow:false} };
export const dynamic = "force-dynamic";
type Search = Record<string,string|string[]|undefined>;
function paramsOf(input:Search) { const p=new URLSearchParams(); for(const [k,v] of Object.entries(input)) if(Array.isArray(v))v.forEach((x)=>p.append(k,x));else if(v!==undefined)p.append(k,v);return p; }
function pageUrl(f:MatrixFilters,page:number) { const p=matrixSearchParams(f,page).toString(); return `/laporan/rekap${p ? `?${p}` : ""}`; }

export default async function ReportPage({searchParams}:{searchParams:Promise<Search>}) {
  const { allowed } = await requireAdminAccess("reports.view");
  if (!allowed) return <AccessDenied section="Laporan" title="Rekap Hasil Tes" />;
  const rawSearch = await searchParams;
  const searchList = paramsOf(rawSearch);
  const parsed=parseMatrixFilters(searchList);
  if(!parsed.ok) return <div className="mx-auto max-w-5xl p-6"><h1 className="text-2xl font-bold">Rekap Hasil Tes</h1><Alert variant="destructive" className="mt-5"><CircleAlert className="size-4" /><AlertTitle>Filter tidak valid</AlertTitle><AlertDescription>{parsed.error} <Link href="/laporan/rekap" className="underline">Atur ulang filter</Link>.</AlertDescription></Alert></div>;
  const applySmartDefaults = Object.keys(rawSearch).length === 0 && !parsed.filters.showAll;
  let data:MatrixData;
  try { data=await withMatrixSnapshot(parsed.filters,parsed.page,false,(result)=>result,{applySmartDefaults, zoneExplicit: searchList.has("zona")}); }
  catch(error) {if(error instanceof MatrixSessionExpired)redirect("/login");if(error instanceof MatrixPermissionDenied)return <AccessDenied section="Laporan" title="Rekap Hasil Tes" />;return <div className="mx-auto max-w-5xl p-6"><h1 className="text-2xl font-bold">Rekap Hasil Tes</h1><Alert variant="destructive" className="mt-5"><CircleAlert className="size-4" /><AlertTitle>Rekap belum dapat dimuat</AlertTitle><AlertDescription>Periksa PostgreSQL dan migrasi terbaru.</AlertDescription></Alert></div>;}
  const f = data.effectiveFilters;
  const opts=data.options!; const unknownYear=f.yearId && !opts.years.some((x)=>x.id===f.yearId),unknownPeriod=f.periodId && !opts.periods.some((x)=>x.id===f.periodId),unknownTest=f.testId && !opts.tests.some((x)=>x.id===f.testId),unknownClass=f.className && !opts.classes.includes(f.className);
  const selectedYear = opts.years.find((x) => x.id === f.yearId);
  const selectedPeriod = opts.periods.find((x) => x.id === f.periodId);
  const exportUrl=`/laporan/rekap/unduh?${matrixSearchParams({ ...f, showAll: false })}`;
  const previewUrl=`/laporan/rekap/pratinjau?${matrixSearchParams({ ...f, showAll: false })}`;
  return <div className="mx-auto w-full max-w-[1500px] px-4 pb-12 pt-7 sm:px-7 lg:px-9 lg:pt-9"><div className="mb-6 flex flex-wrap items-start justify-between gap-3"><div className="flex items-start gap-3"><span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"><BarChart3 className="size-5" /></span><div><p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Laporan</p><h1 className="mt-1 text-[26px] font-bold tracking-tight sm:text-[30px]">Rekap Hasil Tes</h1><p className="mt-2 text-[13px] text-muted-foreground">Siswa sebagai baris, tes sebagai kolom.</p></div></div>{data.total>0 && !data.warning ? <ExcelExportDialog label="Unduh Excel" previewUrl={previewUrl} downloadUrl={exportUrl} defaultName="rekap-hasil-nusacbt" /> : <Button disabled><Download className="size-4" /> Unduh Excel</Button>}</div>
    <Alert className="mb-5"><Info className="size-4" /><AlertTitle>Cara membaca rekap</AlertTitle><AlertDescription className="text-xs leading-5">Hanya pengerjaan selesai yang cocok seluruh filter dihitung dengan metode tes (tertinggi atau rata-rata). Ini dapat berbeda dari nilai akhir yang ditetapkan dan tidak mengubahnya. Saat gabung, nilai Susulan berwarna biru; jika Reguler dan Susulan sama-sama ada untuk siswa/tes, sel bertanda <strong>Periksa</strong> dan tidak dihitung. Rata-rata hanya dari nilai tes yang tersedia, bukan nol untuk sel kosong atau bentrok.</AlertDescription></Alert>
    <Card className="mb-5 gap-0 overflow-visible rounded-[20px] p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-bold">Filter rekap</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Rentang memakai tanggal <strong>selesai pengerjaan</strong> pada zona yang dipilih, termasuk seluruh tanggal akhir. Kelas dan nama adalah snapshot saat pengerjaan dimulai.</p>
        </div>
        {data.defaultApplied && (
          <Badge variant="secondary" className="rounded-full text-[10px]">
            Filter otomatis: {[selectedYear?.name, selectedPeriod?.name].filter(Boolean).join(" · ") || "Tahun ajaran aktif"}
          </Badge>
        )}
      </div>
      <MatrixFilterBar
        years={unknownYear ? [...opts.years, { id: f.yearId!, name: "Tahun tidak ditemukan" }] : opts.years}
        periods={unknownPeriod ? [...opts.periods, { id: f.periodId!, name: "Periode tidak ditemukan", year: null }] : opts.periods}
        classes={unknownClass ? [...opts.classes, f.className!] : opts.classes}
        tests={opts.tests}
        unknownTestId={unknownTest ? f.testId : null}
        initial={{ yearId: f.yearId ?? "", periodId: f.periodId ?? "", testId: f.testId ?? "", className: f.className ?? "", student: f.student ?? "", kind: f.kind, merge: f.merge, from: f.from ?? "", to: f.to ?? "" }}
        zone={f.zone}
        zoneExplicit={searchList.has("zona")}
        showAll={f.showAll}
      /></Card>
    <Card className="gap-0 overflow-hidden rounded-[20px] py-0"><div className="flex flex-wrap items-end justify-between gap-3 border-b p-5"><div><h2 className="font-bold">Matriks hasil <Badge variant="secondary">{data.total} siswa</Badge></h2><p className="mt-1 text-xs leading-5 text-muted-foreground">{data.columns.length} tes · {data.attempts} pengerjaan selesai cocok. Nama dan kelas siswa memakai snapshot cocok terbaru.</p></div><div className="flex w-full flex-wrap items-center gap-3 sm:w-auto"><p className="text-xs text-muted-foreground">Maksimal {MATRIX_MAX_STUDENTS} siswa, {MATRIX_MAX_TESTS} tes, dan {MATRIX_MAX_ATTEMPTS.toLocaleString("id-ID")} pengerjaan cocok.</p>{data.total>0 && !data.warning ? <ExcelExportDialog label="Unduh Excel" previewUrl={previewUrl} downloadUrl={exportUrl} defaultName="rekap-hasil-nusacbt" /> : <Button disabled><Download className="size-4" /> Unduh Excel</Button>}</div></div>
      {data.warning ? <p role="alert" className="p-5 text-sm text-destructive">{data.warning} Hasil tidak ditampilkan sebagian.</p> : !data.rows.length ? <p className="p-10 text-center text-sm text-muted-foreground">Tidak ada pengerjaan selesai yang cocok dengan filter.</p> : <MatrixReportTable columns={data.columns} rows={data.rows} page={data.page} pageSize={MATRIX_PAGE_SIZE} />}
      {data.pages>1 && <nav aria-label="Halaman rekap" className="flex flex-wrap items-center justify-between gap-2 border-t p-5 text-xs"><span>Halaman {data.page} dari {data.pages}</span><div className="flex gap-2">{data.page>1 && <Button asChild size="sm" variant="outline"><Link href={pageUrl(f,data.page-1)}><ChevronLeft className="size-4" /> Sebelumnya</Link></Button>}{data.page<data.pages && <Button asChild size="sm" variant="outline"><Link href={pageUrl(f,data.page+1)}>Berikutnya <ChevronRight className="size-4" /></Link></Button>}</div></nav>}
    </Card>
  </div>;
}
