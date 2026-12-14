import { BackLink } from "@/components/back-link";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarClock, ChartNoAxesCombined, CircleAlert } from "lucide-react";
import type { PoolClient } from "pg";

import { AccessDenied } from "@/components/access-denied";
import { lockActiveAdminSession, requireAdminAccess } from "@/lib/admin-auth";
import { adminHasAnyPermission, adminHasPermission } from "@/lib/admin-permissions.mjs";
import { APP_TIME_ZONE_IANA, loadDefaultTimeZoneWithClient } from "@/lib/app-settings-service";
import { validDataId } from "@/lib/class-validation.mjs";
import { loadSessionPlanWithClient, ScheduleSessionExpired } from "@/lib/exam-session-service";
import type { ExamRun, SessionPlanPage, SessionStudent } from "@/lib/exam-session-types";
import type { ExamTest, ExamTimeZone } from "@/lib/exam-test-types";
import { getPostgresPool } from "@/lib/postgres";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ExamRunManager } from "./run-manager";

export const metadata = { title: "Pelaksanaan Tes", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
class SchedulePermissionDenied extends Error {}

export default async function ExamRunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ atur?: string | string[] }> }) {
  const { admin: currentAdmin, allowed } = await requireAdminAccess("exams.manage");
  if (!allowed) return <AccessDenied section="Data tes" title="Pelaksanaan Tes" />;
  const canOpenMonitoring = adminHasAnyPermission(currentAdmin, ["monitoring.view", "grading_overrides.manage"]);
  const id=validDataId((await params).id);
  if (!id) return <Failure message="Identitas tes tidak valid." />;
  const initialRunId = validDataId((await searchParams).atur);
  let client: PoolClient | undefined; let test: ExamTest | undefined; let plan: SessionPlanPage | undefined; let runs: ExamRun[]=[];
  let defaultTimeZone: ExamTimeZone = "WIB";
  try {
    client=await getPostgresPool().connect(); await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    const admin=await lockActiveAdminSession(client);
    if (!admin) throw new ScheduleSessionExpired();
    if (!adminHasPermission(admin, "exams.manage")) throw new SchedulePermissionDenied();
    defaultTimeZone = await loadDefaultTimeZoneWithClient(client);
    const ianaZone = APP_TIME_ZONE_IANA[defaultTimeZone];
    test=(await client.query<ExamTest>(
      `SELECT e.id::text AS id,e.xmin::text AS revision,e.name,COALESCE(e.tags,ARRAY[]::text[]) AS tags,
        e.period_id::text AS "periodId",p.name AS "periodName",
        to_char(p.start_date,'YYYY-MM-DD') AS "periodStartDate",
        CASE WHEN p.end_date IS NULL THEN NULL ELSE to_char(p.end_date,'YYYY-MM-DD') END AS "periodEndDate",
        to_char(e.starts_at AT TIME ZONE $2,'YYYY-MM-DD"T"HH24:MI') AS "startLocal",
        to_char((e.starts_at+e.duration_minutes*interval '1 minute') AT TIME ZONE $2,'YYYY-MM-DD"T"HH24:MI') AS "endLocal",
        $3::text AS "timeZone",e.duration_minutes AS "durationMinutes",e.shuffle_questions AS "shuffleQuestions",e.shuffle_options AS "shuffleOptions",
        COALESCE((SELECT array_agg(eq.question_id::text ORDER BY eq.position) FROM exam_test_questions eq WHERE eq.exam_test_id=e.id),ARRAY[]::text[]) AS "questionIds"
       FROM exam_tests e JOIN exam_periods p ON p.id=e.period_id WHERE e.id=$1::bigint`,[id, ianaZone, defaultTimeZone],
    )).rows[0];
    if (test) {
      plan=await loadSessionPlanWithClient(client,test.periodId);
      runs=(await client.query<ExamRun>(
        `SELECT r.id::text AS id,r.xmin::text AS revision,r.kind,r.label,r.session_number AS "sessionNumber",
          to_char(r.starts_at AT TIME ZONE $2,'YYYY-MM-DD"T"HH24:MI') AS "startLocal",
          to_char((r.starts_at+r.duration_minutes*interval '1 minute') AT TIME ZONE $2,'YYYY-MM-DD"T"HH24:MI') AS "endLocal",
          $3::text AS "timeZone",r.duration_minutes AS "durationMinutes",r.question_mode AS "questionMode",
          to_char(r.published_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS "UTC"') AS "publishedAt",u.username AS "publishedBy",
          COALESCE((SELECT array_agg(p.student_id::text ORDER BY p.student_id) FROM exam_schedule_participants p WHERE p.run_id=r.id),ARRAY[]::text[]) AS "participantIds",
          COALESCE((SELECT array_agg(q.question_id::text ORDER BY q.position) FROM exam_schedule_custom_questions q WHERE q.run_id=r.id),ARRAY[]::text[]) AS "customQuestionIds"
         FROM exam_schedule_runs r LEFT JOIN admin_users u ON u.id=r.published_by WHERE r.exam_test_id=$1::bigint ORDER BY r.starts_at,r.id`, [id, ianaZone, defaultTimeZone],
      )).rows;
      // Sertakan peserta draf lama yang penempatannya telah berakhir agar admin
      // melihat dan dapat mengeluarkannya; server menolak rilis tanpa kelas aktif.
      const known=plan.students.map((s)=>s.studentId);
      const missing=(await client.query<SessionStudent>(
        `SELECT DISTINCT ON (s.id) s.id::text AS "studentId",s.name AS "studentName",s.nisn,old.id::text AS "placementId",
          old.class_id::text AS "classId",old.class_name_snapshot AS "classLabel",false AS active,NULL::smallint AS "sessionNumber"
         FROM exam_schedule_participants rp JOIN school_students s ON s.id=rp.student_id JOIN student_class_placements old ON old.id=rp.placement_id
         WHERE rp.exam_test_id=$1::bigint AND NOT (s.id=ANY($2::bigint[])) ORDER BY s.id,rp.run_id DESC`, [id,known],
      )).rows;
      plan.students.push(...missing);
    }
    const active=await lockActiveAdminSession(client);
    if (!active || active.id !== admin.id) throw new ScheduleSessionExpired();
    await client.query("COMMIT");
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(()=>{});
    if (error instanceof ScheduleSessionExpired) redirect("/login");
    if (error instanceof SchedulePermissionDenied) return <AccessDenied section="Data tes" title="Pelaksanaan Tes" />;
    return <Failure message="Pastikan database berjalan dan migrasi terbaru telah diterapkan." />;
  } finally { client?.release(); }
  if (!test || !plan) return <Failure message="Tes tidak ditemukan atau telah dihapus." />;
  return <div className="mx-auto w-full max-w-[1500px] px-4 pb-12 pt-7 sm:px-7 lg:px-9 lg:pt-9"><BackLink href="/data-tes/daftar" className="mb-4">Kembali ke Daftar Tes</BackLink><div className="mb-6 flex flex-wrap items-start justify-between gap-3"><div className="flex min-w-0 items-start gap-3"><span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"><CalendarClock className="size-5" /></span><div className="min-w-0"><p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Data tes</p><h1 className="mt-1 break-words text-[26px] leading-tight font-bold tracking-tight sm:text-[30px]">Pelaksanaan Tes</h1><p className="mt-2 break-words text-[13px] leading-6 text-muted-foreground">{test.name} · {test.periodName} · {test.questionIds.length} soal · {test.durationMinutes} menit ({defaultTimeZone})</p>{test.tags.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Tag rancangan tes">{test.tags.map((tag) => <Badge key={tag} variant="secondary" className="rounded-full text-[11px] font-medium">{tag}</Badge>)}</div>}</div></div>{canOpenMonitoring && <Button asChild variant="outline" className="rounded-xl"><Link href={`/data-tes/monitoring?tes=${test.id}`}><ChartNoAxesCombined className="size-4" /> Hasil / Monitoring</Link></Button>}</div><ExamRunManager key={`${test.id}-${test.revision}`} test={test} plan={plan} runs={runs} initialRunId={initialRunId} defaultTimeZone={defaultTimeZone} /></div>;
}
function Failure({message}:{message:string}) { return <div className="mx-auto w-full max-w-[1500px] px-4 py-8 sm:px-7 lg:px-9"><h1 className="text-[29px] font-bold">Pelaksanaan Tes</h1><Alert variant="destructive" role="alert" className="mt-6 max-w-2xl"><CircleAlert className="size-4" /><AlertTitle>Pelaksanaan belum dapat dimuat</AlertTitle><AlertDescription>{message} <Link href="/data-tes/daftar" className="underline">Kembali ke Daftar Tes</Link>.</AlertDescription></Alert></div>; }
