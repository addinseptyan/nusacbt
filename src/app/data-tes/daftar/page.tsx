import { CircleAlert, ClipboardList } from "lucide-react";
import type { PoolClient } from "pg";

import type { TimelineClock, TimelineItem } from "@/app/data-tes/daftar/exam-timeline";
import { ExamTestManager } from "@/app/data-tes/daftar/exam-test-manager";
import { AccessDenied } from "@/components/access-denied";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requireAdminAccess } from "@/lib/admin-auth";
import { APP_TIME_ZONE_IANA, loadDefaultTimeZoneWithClient } from "@/lib/app-settings-service";
import type { ExamPeriodOption, ExamTest, ExamTimeZone } from "@/lib/exam-test-types";
import { summarizeTestSubjects } from "@/lib/exam-test-subjects.mjs";
import { getPostgresPool } from "@/lib/postgres";
import type { QuestionTopicOption } from "@/lib/question-types";
import { loadReferencedQuestionTopics, type ExamSubjectTopic } from "@/lib/exam-question-bank";

export const metadata = { title: "Daftar Tes" };
export const dynamic = "force-dynamic";


export default async function ExamTestsPage() {
  const { allowed } = await requireAdminAccess("exams.manage");
  if (!allowed) return <AccessDenied section="Data tes" title="Daftar Tes" />;
  let periods: ExamPeriodOption[]; let tests: ExamTest[]; let topics: QuestionTopicOption[]; let timeline: TimelineItem[]; let clock: TimelineClock; let topicByQuestionId: Map<string, ExamSubjectTopic>;
  let defaultTimeZone: ExamTimeZone = "WIB";
  let client: PoolClient | undefined;
  try {
    client = await getPostgresPool().connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    defaultTimeZone = await loadDefaultTimeZoneWithClient(client);
    const ianaZone = APP_TIME_ZONE_IANA[defaultTimeZone];
    const periodResult = await client.query<ExamPeriodOption>(
      `SELECT id::text AS id, name, to_char(start_date,'YYYY-MM-DD') AS "startDate",
         CASE WHEN end_date IS NULL THEN NULL ELSE to_char(end_date,'YYYY-MM-DD') END AS "endDate",
         is_active AS "isActive"
       FROM exam_periods ORDER BY is_active DESC, start_date DESC, id DESC`,
    );
    const testResult = await client.query<ExamTest>(
      `SELECT e.id::text AS id, e.xmin::text AS revision, e.name,
         COALESCE(e.tags, ARRAY[]::text[]) AS tags,
         e.period_id::text AS "periodId", p.name AS "periodName",
         to_char(p.start_date, 'YYYY-MM-DD') AS "periodStartDate",
         CASE WHEN p.end_date IS NULL THEN NULL ELSE to_char(p.end_date, 'YYYY-MM-DD') END AS "periodEndDate",
         to_char(e.starts_at AT TIME ZONE $1, 'YYYY-MM-DD"T"HH24:MI') AS "startLocal",
         to_char((e.starts_at + e.duration_minutes * interval '1 minute') AT TIME ZONE $1, 'YYYY-MM-DD"T"HH24:MI') AS "endLocal",
         $2::text AS "timeZone", e.duration_minutes AS "durationMinutes", e.shuffle_questions AS "shuffleQuestions", e.shuffle_options AS "shuffleOptions",
         COALESCE((SELECT array_agg(eq.question_id::text ORDER BY eq.position) FROM exam_test_questions eq WHERE eq.exam_test_id=e.id), ARRAY[]::text[]) AS "questionIds",
         json_build_object(
           'regular', json_build_object(
             'draft', COALESCE(rs."regularDraft", 0),
             'published', COALESCE(rs."regularPublished", 0)
           ),
           'makeup', json_build_object(
             'draft', COALESCE(rs."makeupDraft", 0),
             'published', COALESCE(rs."makeupPublished", 0)
           ),
           'remedial', json_build_object(
             'draft', COALESCE(rs."remedialDraft", 0),
             'published', COALESCE(rs."remedialPublished", 0)
           )
         ) AS "runSummary"
       FROM exam_tests e
       JOIN exam_periods p ON p.id=e.period_id
       LEFT JOIN (
         SELECT exam_test_id,
           count(*) FILTER (WHERE kind = 'regular' AND published_at IS NULL)::int AS "regularDraft",
           count(*) FILTER (WHERE kind = 'regular' AND published_at IS NOT NULL)::int AS "regularPublished",
           count(*) FILTER (WHERE kind = 'makeup' AND published_at IS NULL)::int AS "makeupDraft",
           count(*) FILTER (WHERE kind = 'makeup' AND published_at IS NOT NULL)::int AS "makeupPublished",
           count(*) FILTER (WHERE kind = 'remedial' AND published_at IS NULL)::int AS "remedialDraft",
           count(*) FILTER (WHERE kind = 'remedial' AND published_at IS NOT NULL)::int AS "remedialPublished"
         FROM exam_schedule_runs
         GROUP BY exam_test_id
       ) rs ON rs.exam_test_id = e.id
       ORDER BY lower(e.name) ASC, e.name ASC, e.starts_at DESC, e.id DESC`,
      [ianaZone, defaultTimeZone],
    );
    const timelineResult = await client.query<TimelineItem>(
      `SELECT t.id::text AS "testId",r.id::text AS "runId",t.name AS "testName",COALESCE(t.tags, ARRAY[]::text[]) AS tags,p.name AS "periodName",
         r.kind,r.label,(r.published_at IS NOT NULL) AS published,
         to_char(r.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "startUtc",
         r.time_zone AS "timeZone",r.duration_minutes AS "durationMinutes",
         COALESCE((SELECT array_agg(DISTINCT pl.class_name_snapshot ORDER BY pl.class_name_snapshot) FROM exam_schedule_participants sp JOIN student_class_placements pl ON pl.id=sp.placement_id WHERE sp.run_id=r.id),ARRAY[]::text[]) AS "classNames"
       FROM exam_schedule_runs r JOIN exam_tests t ON t.id=r.exam_test_id JOIN exam_periods p ON p.id=t.period_id
       UNION ALL
       SELECT t.id::text,NULL::text,t.name,COALESCE(t.tags, ARRAY[]::text[]),p.name,NULL::text,NULL::text,false,
         to_char(t.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),t.time_zone,t.duration_minutes,ARRAY[]::text[]
       FROM exam_tests t JOIN exam_periods p ON p.id=t.period_id
       WHERE NOT EXISTS (SELECT 1 FROM exam_schedule_runs r WHERE r.exam_test_id=t.id)`,
    );
    const clockResult = await client.query<TimelineClock>(
      `SELECT to_char(statement_timestamp() AT TIME ZONE 'Asia/Jakarta','YYYY-MM-DD') AS "WIB",
         to_char(statement_timestamp() AT TIME ZONE 'Asia/Makassar','YYYY-MM-DD') AS "WITA",
         to_char(statement_timestamp() AT TIME ZONE 'Asia/Jayapura','YYYY-MM-DD') AS "WIT",
         to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS now`,
    );
    const topicResult = await client.query<QuestionTopicOption>(
      `SELECT t.id::text AS id, t.name, COALESCE(t.tags, ARRAY[]::text[]) AS tags,
         count(q.id)::int AS "questionCount"
       FROM question_topics t
       LEFT JOIN question_bank q ON q.topic_id = t.id
       GROUP BY t.id
       ORDER BY lower(t.name), t.tags_signature, t.name, t.id`,
    );
    topicByQuestionId = await loadReferencedQuestionTopics(client);
    await client.query("COMMIT");
    periods = periodResult.rows; tests = testResult.rows; topics = topicResult.rows; timeline = timelineResult.rows; clock = clockResult.rows[0];
    tests = tests.map((test) => ({ ...test, subjects: summarizeTestSubjects(test.questionIds, topicByQuestionId) }));
  } catch {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return (
      <div className="mx-auto w-full max-w-[1500px] px-4 py-8 sm:px-7 lg:px-9">
        <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Data tes</p>
        <h1 className="mt-2 text-[29px] font-bold tracking-tight">Daftar Tes</h1>
        <Alert variant="destructive" role="alert" className="mt-6 max-w-2xl"><CircleAlert className="size-4" /><AlertTitle>Daftar tes belum dapat dimuat</AlertTitle><AlertDescription>Pastikan PostgreSQL berjalan dan migrasi terbaru telah dijalankan dengan <code>npm run db:migrate</code>.</AlertDescription></Alert>
      </div>
    );
  } finally { client?.release(); }

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-12 pt-7 sm:px-7 lg:px-9 lg:pt-9">
      <div className="mb-6 flex items-start gap-3">
        <span className="mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"><ClipboardList className="size-5" /></span>
        <div className="min-w-0"><p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Data tes</p><h1 className="mt-1 text-[26px] leading-tight font-bold tracking-tight sm:text-[30px]">Daftar Tes</h1><p className="mt-2 text-[13px] leading-6 text-muted-foreground">Siapkan rancangan, jadwal, soal, dan pengaturan acak untuk setiap tes.</p></div>
      </div>
      <ExamTestManager periods={periods} tests={tests} topics={topics} timeline={timeline} clock={clock} defaultTimeZone={defaultTimeZone} />
    </div>
  );
}
