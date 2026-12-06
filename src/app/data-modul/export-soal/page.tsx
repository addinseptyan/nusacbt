import { CircleAlert, FileOutput } from "lucide-react";

import { ExportWordManager, type ExportQuestionSummary } from "@/app/data-modul/export-soal/export-manager";
import { AccessDenied } from "@/components/access-denied";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requireAdminAccess } from "@/lib/admin-auth";
import { getPostgresPool } from "@/lib/postgres";
import type { QuestionLetter, QuestionTopicOption } from "@/lib/question-types";
import { buildExportFilter, countExportQuestions, EXPORT_BATCH_SIZE, EXPORT_LIST_PAGE_SIZE, EXPORT_ORDER_SQL } from "@/lib/question-export-query";

export const metadata = { title: "Export Soal Word" };
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;
function singleParam(val: string | string[] | undefined): string {
  return typeof val === "string" ? val.trim() : Array.isArray(val) && typeof val[0] === "string" ? val[0].trim() : "";
}

export default async function ExportWordPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { allowed } = await requireAdminAccess("questions.export");
  if (!allowed) {
    return <AccessDenied section="Data modul" title="Export Soal Word" />;
  }
  const params = await searchParams;
  const rawTopic = singleParam(params.topik);
  const topicId = /^[1-9]\d{0,18}$/.test(rawTopic) ? rawTopic : "";
  const search = singleParam(params.cari).slice(0, 100);

  let topics: QuestionTopicOption[];
  let questions: ExportQuestionSummary[];
  let total = 0;
  let page = 0;
  let initialSelectedIds: string[] = [];

  try {
    const pool = getPostgresPool();
    const { whereSql, values } = buildExportFilter(topicId, search);
    total = await countExportQuestions(pool, topicId, search);
    const pageCount = Math.max(1, Math.ceil(total / EXPORT_LIST_PAGE_SIZE));
    const requestedPage = Number.parseInt(singleParam(params.halaman) || "1", 10);
    page = Math.min(Math.max(0, (Number.isFinite(requestedPage) ? requestedPage : 1) - 1), pageCount - 1);
    const [topicResult, questionResult, idResult] = await Promise.all([
      pool.query<QuestionTopicOption>(
        `SELECT t.id::text AS id, t.name, COALESCE(t.tags, ARRAY[]::text[]) AS tags, count(q.id)::int AS "questionCount"
         FROM question_topics t
         LEFT JOIN question_bank q ON q.topic_id = t.id
         GROUP BY t.id
         ORDER BY lower(t.name), t.tags_signature, t.name, t.id`,
      ),
      pool.query<{
        id: string;
        topicId: string;
        topicName: string;
        topicTags: string[];
        promptPreview: string;
        hasPromptImage: boolean;
        optionImageCount: number;
        correctOption: QuestionLetter;
      }>(
        `SELECT q.id::text AS id,
          q.topic_id::text AS "topicId",
          t.name AS "topicName",
          t.tags AS "topicTags",
          left(q.prompt_text, 240) AS "promptPreview",
          (q.prompt_image IS NOT NULL) AS "hasPromptImage",
          ((q.option_a_image IS NOT NULL)::int + (q.option_b_image IS NOT NULL)::int + (q.option_c_image IS NOT NULL)::int + (q.option_d_image IS NOT NULL)::int + (q.option_e_image IS NOT NULL)::int) AS "optionImageCount",
          q.correct_option AS "correctOption"
         FROM question_bank q
         JOIN question_topics t ON t.id = q.topic_id
         ${whereSql}
         ${EXPORT_ORDER_SQL}
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, EXPORT_LIST_PAGE_SIZE, page * EXPORT_LIST_PAGE_SIZE],
      ),
      // Pilihan awal sama dengan batch pertama; sisanya diambil saat batch dipilih.
      pool.query<{ id: string }>(
        `SELECT q.id::text AS id
         FROM question_bank q
         JOIN question_topics t ON t.id = q.topic_id
         ${whereSql}
         ${EXPORT_ORDER_SQL}
         LIMIT ${EXPORT_BATCH_SIZE}`,
        values,
      ),
    ]);

    topics = topicResult.rows;
    questions = questionResult.rows;
    initialSelectedIds = idResult.rows.map((row) => row.id);
  } catch {
    return (
      <div className="mx-auto w-full max-w-[1500px] px-4 py-8 sm:px-7 lg:px-9">
        <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Data modul</p>
        <h1 className="mt-2 text-[29px] font-bold tracking-tight">Export Soal Word</h1>
        <Alert variant="destructive" role="alert" className="mt-6 max-w-2xl">
          <CircleAlert className="size-4" />
          <AlertTitle>Daftar soal belum dapat dimuat</AlertTitle>
          <AlertDescription>Pastikan PostgreSQL berjalan dan migrasi terbaru sudah diterapkan.</AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-12 pt-7 sm:px-7 lg:px-9 lg:pt-9">
      <div className="mb-6 flex items-start gap-3">
        <span className="mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-2xl bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300">
          <FileOutput className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Data modul</p>
          <h1 className="mt-1 text-[26px] leading-tight font-bold tracking-tight sm:text-[30px]">Export Soal Word</h1>
          <p className="mt-2 text-[13px] leading-6 text-muted-foreground">
            Ekspor soal pilihan ganda beserta gambar, tabel, rumus, dan kunci jawaban ke dokumen Word (.docx).
          </p>
        </div>
      </div>

      <ExportWordManager
        key={`${topicId}:${search}:${total}`}
        topics={topics}
        questions={questions}
        total={total}
        page={page}
        initialSelectedIds={initialSelectedIds}
        initialTopicId={topicId}
        initialSearch={search}
      />
    </div>
  );
}
