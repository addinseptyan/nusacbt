import { Tags, CircleAlert } from "lucide-react";

import { TagManager } from "@/app/data-modul/topik/tag-manager";
import { AccessDenied } from "@/components/access-denied";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requireAdminAccess } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { getPostgresPool } from "@/lib/postgres";
import { mergeTagRegistry, summarizeTagUsage } from "@/lib/topic-tags.mjs";

export const metadata = { title: "Tag Mata Pelajaran" };
export const dynamic = "force-dynamic";

export default async function TopicTagsPage() {
  const { allowed, admin } = await requireAdminAccess("topics.manage");
  if (!allowed || !admin) {
    return <AccessDenied section="Data modul" title="Tag Mata Pelajaran" />;
  }
  const canManage = adminHasPermission(admin, "topics.manage");

  let usage;
  try {
    const pool = getPostgresPool();
    const registry = await pool.query<{ name: string }>("SELECT name FROM topic_tags ORDER BY lower(name), name");
    const topics = await pool.query<{ name: string; tags: string[] }>("SELECT name, tags FROM question_topics ORDER BY lower(name), tags_signature, name, id");
    usage = mergeTagRegistry(registry.rows.map((row) => row.name), summarizeTagUsage(topics.rows));
  } catch {
    return (
      <div className="mx-auto w-full max-w-[1500px] px-4 py-8 sm:px-7 lg:px-9">
        <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Data modul</p>
        <h1 className="mt-2 text-[29px] font-bold tracking-tight">Tag Mata Pelajaran</h1>
        <Alert variant="destructive" role="alert" className="mt-6 max-w-2xl">
          <CircleAlert className="size-4" />
          <AlertTitle>Daftar tag belum dapat dimuat</AlertTitle>
          <AlertDescription>Pastikan PostgreSQL berjalan dan migrasi terbaru telah dijalankan dengan <code>npm run db:migrate</code>.</AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-12 pt-7 sm:px-7 lg:px-9 lg:pt-9">
      <div className="mb-6 flex items-start gap-3">
        <span className="mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-2xl bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300"><Tags className="size-5" /></span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Data modul</p>
          <h1 className="mt-1 text-[26px] leading-tight font-bold tracking-tight sm:text-[30px]">Tag Mata Pelajaran</h1>
          <p className="mt-2 text-[13px] leading-6 text-muted-foreground">Lihat semua tag beserta jumlah pemakaiannya. Ubah nama tag untuk semua mata pelajaran, gabungkan tag yang ganda, atau hapus tag yang tidak dipakai.</p>
        </div>
      </div>
      <TagManager usage={usage} canManage={canManage} />
    </div>
  );
}
