import { BackLink } from "@/components/back-link";
import { BookOpenCheck, CircleAlert } from "lucide-react";

import { QuestionManager } from "@/app/data-modul/soal/question-manager";
import { AccessDenied } from "@/components/access-denied";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requireAdminAccess } from "@/lib/admin-auth";
import { validDataId } from "@/lib/class-validation.mjs";
import { getPostgresPool } from "@/lib/postgres";
import { countQuestions, loadQuestionPage, parseQuestionSearch, QUESTION_PAGE_SIZE, toQuestion } from "@/lib/question-bank-query";
import type { Question, QuestionTopicOption } from "@/lib/question-types";

export const metadata = { title: "Bank Soal" };
export const dynamic = "force-dynamic";

export default async function QuestionsPage({
  searchParams,
}: {
  searchParams: Promise<{ topik?: string | string[]; mapel?: string | string[]; cari?: string | string[]; halaman?: string | string[] }>;
}) {
  const { allowed } = await requireAdminAccess("questions.manage");
  if (!allowed) {
    return <AccessDenied section="Data modul" title="Bank Soal" />;
  }
  const params = await searchParams;
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? (value[0] ?? "") : (value ?? ""));
  const requestedTopicId = validDataId(first(params.topik)) ?? "";
  const requestedFilterId = validDataId(first(params.mapel)) ?? "";
  const query = first(params.cari).slice(0, 200);
  const tokens = parseQuestionSearch(query);
  const requestedPage = Number.parseInt(first(params.halaman) || "1", 10);

  let topics: QuestionTopicOption[];
  let questions: Question[];
  let matching = 0;
  let page = 0;
  let totalQuestions = 0;
  try {
    const pool = getPostgresPool();
    const topicResult = await pool.query<QuestionTopicOption>(
      `SELECT t.id::text AS id, t.name, COALESCE(t.tags, ARRAY[]::text[]) AS tags, count(q.id)::int AS "questionCount"
        FROM question_topics t
        LEFT JOIN question_bank q ON q.topic_id = t.id
        GROUP BY t.id
        ORDER BY lower(t.name), t.tags_signature, t.name, t.id`,
    );
    topics = topicResult.rows;
    totalQuestions = topics.reduce((sum, topic) => sum + (topic.questionCount ?? 0), 0);
    // Tampilan per mapel (?topik=) memakai kontrol batch; filter mapel di tampilan semua memakai ?mapel=.
    const scopedTopicId = requestedTopicId && topics.some((topic) => topic.id === requestedTopicId) ? requestedTopicId : "";
    const filterTopicId = scopedTopicId || (requestedFilterId && topics.some((topic) => topic.id === requestedFilterId) ? requestedFilterId : "");
    matching = await countQuestions(pool, filterTopicId || null, tokens);
    const pageCount = Math.max(1, Math.ceil(matching / QUESTION_PAGE_SIZE));
    page = Math.min(Math.max(0, (Number.isFinite(requestedPage) ? requestedPage : 1) - 1), pageCount - 1);
    const rows = await loadQuestionPage(pool, filterTopicId || null, tokens, page);
    questions = rows.map(toQuestion);
  } catch {
    return (
      <div className="mx-auto w-full max-w-[1500px] px-4 py-8 sm:px-7 lg:px-9">
        <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Data modul</p>
        <h1 className="mt-2 text-[29px] font-bold tracking-tight">Bank Soal</h1>
        <Alert variant="destructive" role="alert" className="mt-6 max-w-2xl">
          <CircleAlert className="size-4" />
          <AlertTitle>Daftar soal belum dapat dimuat</AlertTitle>
          <AlertDescription>Pastikan PostgreSQL berjalan dan migrasi terbaru telah dijalankan dengan <code>npm run db:migrate</code>.</AlertDescription>
        </Alert>
      </div>
    );
  }

  const initialTopicId = requestedTopicId && topics.some((topic) => topic.id === requestedTopicId) ? requestedTopicId : "";
  const activeTopic = initialTopicId ? topics.find((topic) => topic.id === initialTopicId) ?? null : null;
  const initialFilterId = !initialTopicId && requestedFilterId && topics.some((topic) => topic.id === requestedFilterId) ? requestedFilterId : "";

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-12 pt-7 sm:px-7 lg:px-9 lg:pt-9">
      <BackLink href="/data-modul/topik" className="mb-4">Kembali ke Mata Pelajaran</BackLink>
      <div className="mb-6 flex items-start gap-3">
        <span className="mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-2xl bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300"><BookOpenCheck className="size-5" /></span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Data modul · Mata Pelajaran</p>
          <h1 className="mt-1 text-[26px] leading-tight font-bold tracking-tight sm:text-[30px]">Bank Soal{activeTopic ? ` · ${activeTopic.name}` : ""}</h1>
          <p className="mt-2 text-[13px] leading-6 text-muted-foreground">Susun bank soal pilihan ganda berdasarkan mata pelajaran, dengan teks berformat dan tabel.</p>
        </div>
      </div>
      <QuestionManager
        key={`${initialTopicId}|${initialFilterId}`}
        topics={topics}
        questions={questions}
        initialTopicId={initialTopicId}
        initialFilterId={initialFilterId}
        initialQuery={query}
        matching={matching}
        page={page}
        totalQuestions={totalQuestions}
      />
    </div>
  );
}
