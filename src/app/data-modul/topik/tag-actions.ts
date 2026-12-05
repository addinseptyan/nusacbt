"use server";

import { revalidatePath } from "next/cache";
import type { PoolClient } from "pg";

import { lockActiveAdminSession, PERMISSION_DENIED_MESSAGE, requireAdminAccess } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { getPostgresPool } from "@/lib/postgres";
import { replaceTagInList } from "@/lib/topic-tags.mjs";
import type { TopicActionResult } from "@/lib/topic-types";
import { validateTagList } from "@/lib/topic-validation.mjs";

class TagProblem extends Error {
  constructor(message: string, readonly reload = false) { super(message); }
}

function hasSqlState(error: unknown, ...codes: string[]) {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" && codes.includes(error.code);
}

// Tag dicocokkan tanpa memperhatikan huruf besar-kecil, sama seperti di daftar mata pelajaran.
const USES_TAG_SQL = `EXISTS (SELECT 1 FROM unnest(t.tags) AS x(tag) WHERE lower(x.tag) = lower($1))`;

async function beginTagTransaction(client: PoolClient) {
  await client.query("BEGIN");
  const admin = await lockActiveAdminSession(client);
  if (!admin) throw new TagProblem("Sesi admin sudah berakhir. Masuk kembali sebelum melanjutkan.");
  if (!adminHasPermission(admin, "topics.manage")) throw new TagProblem(PERMISSION_DENIED_MESSAGE);
  // Satu antrean untuk semua perubahan registri tag, sama seperti simpan mata pelajaran.
  await client.query("SELECT pg_advisory_xact_lock(hashtext('topic_tags_registry'))");
  return admin;
}

async function commitTagTransaction(client: PoolClient, adminId: string) {
  const active = await lockActiveAdminSession(client);
  if (!active || active.id !== adminId) throw new TagProblem("Sesi admin sudah berakhir. Masuk kembali sebelum melanjutkan.");
  await client.query("COMMIT");
}

function tagErrorResult(error: unknown): TopicActionResult {
  if (error instanceof TagProblem) return { ok: false, error: error.message, reload: error.reload };
  if (hasSqlState(error, "23505")) {
    return { ok: false, error: "Setelah tag diubah, ada mata pelajaran yang namanya dan tagnya sama dengan mata pelajaran lain. Ubah dulu mata pelajaran tersebut." };
  }
  if (hasSqlState(error, "23514")) {
    return { ok: false, error: "Ada mata pelajaran yang melebihi 10 tag setelah perubahan ini." };
  }
  return { ok: false, error: "Hasil perubahan belum dapat dipastikan. Periksa koneksi, lalu muat ulang daftar tag sebelum mencoba lagi.", reload: true };
}

function revalidateTopicPages() {
  revalidatePath("/data-modul/topik");
  revalidatePath("/data-modul/tag");
  revalidatePath("/data-modul/soal");
  revalidatePath("/data-modul/import-soal");
  revalidatePath("/data-modul/export-soal");
  revalidatePath("/data-tes/daftar");
}

async function renameTag(from: string, to: string): Promise<TopicActionResult> {
  let client: PoolClient | undefined;
  let affected = 0;
  try {
    client = await getPostgresPool().connect();
    const admin = await beginTagTransaction(client);

    const topics = await client.query<{ id: string; name: string; tags: string[]; revision: string }>(
      `SELECT t.id::text AS id, t.name, t.tags, t.xmin::text AS revision
       FROM question_topics t
       WHERE ${USES_TAG_SQL}
       ORDER BY t.id FOR UPDATE`,
      [from],
    );
    const source = await client.query<{ id: string }>("SELECT id::text AS id FROM topic_tags WHERE lower(name) = lower($1) FOR UPDATE", [from]);
    if (!topics.rowCount && !source.rowCount) throw new TagProblem("Tag sudah tidak ada. Muat ulang daftar tag.", true);

    for (const row of topics.rows) {
      const next = replaceTagInList(row.tags, from, to);
      if (!next.ok) throw new TagProblem(`Mata pelajaran "${row.name}": ${next.error}`);
      const result = await client.query(
        `UPDATE question_topics SET tags = $1::text[], tags_signature = $2,
           updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 microsecond')
         WHERE id = $3::bigint AND xmin::text = $4 RETURNING id`,
        [next.value, next.signature, row.id, row.revision],
      );
      if (!result.rowCount) throw new TagProblem("Data sudah berubah. Muat ulang daftar tag sebelum mencoba lagi.", true);
      affected += 1;
    }

    // Registri: nama baru yang sudah ada menggabungkan kedua baris; jika belum ada, baris asal diganti namanya.
    const target = await client.query<{ id: string }>("SELECT id::text AS id FROM topic_tags WHERE lower(name) = lower($1) FOR UPDATE", [to]);
    const sourceId = source.rows[0]?.id;
    if (sourceId && target.rowCount && target.rows[0].id !== sourceId) {
      await client.query("DELETE FROM topic_tags WHERE id = $1::bigint", [sourceId]);
    } else if (sourceId) {
      await client.query("UPDATE topic_tags SET name = $2 WHERE id = $1::bigint", [sourceId, to]);
    } else if (!target.rowCount) {
      await client.query("INSERT INTO topic_tags (name) VALUES ($1)", [to]);
    }

    await commitTagTransaction(client, admin.id);
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return tagErrorResult(error);
  } finally { client?.release(); }

  revalidateTopicPages();
  return { ok: true, message: `Tag diubah pada ${affected} mata pelajaran.` };
}

async function removeUnusedTag(tag: string): Promise<TopicActionResult> {
  let client: PoolClient | undefined;
  try {
    client = await getPostgresPool().connect();
    const admin = await beginTagTransaction(client);
    const source = await client.query<{ id: string }>("SELECT id::text AS id FROM topic_tags WHERE lower(name) = lower($1) FOR UPDATE", [tag]);
    if (!source.rowCount) throw new TagProblem("Tag sudah tidak ada. Muat ulang daftar tag.", true);
    const used = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM question_topics t WHERE ${USES_TAG_SQL}`, [tag]);
    if (used.rows[0].n > 0) {
      throw new TagProblem(`Tag masih dipakai ${used.rows[0].n} mata pelajaran dan tidak dapat dihapus. Ubah tag pada mata pelajaran tersebut dahulu.`, true);
    }
    await client.query("DELETE FROM topic_tags WHERE id = $1::bigint", [source.rows[0].id]);
    await commitTagTransaction(client, admin.id);
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return tagErrorResult(error);
  } finally { client?.release(); }

  revalidateTopicPages();
  return { ok: true, message: "Tag dihapus dari daftar." };
}

export async function renameTopicTag(formData: FormData): Promise<TopicActionResult> {
  const { allowed } = await requireAdminAccess("topics.manage");
  if (!allowed) return { ok: false, error: PERMISSION_DENIED_MESSAGE };
  const from = formData.get("from");
  const to = formData.get("to");
  if (typeof from !== "string" || !from.trim()) return { ok: false, error: "Tag asal tidak valid. Muat ulang daftar tag." };
  const parsed = validateTagList(typeof to === "string" ? to : "", "mata pelajaran / topik");
  if (!parsed.ok || parsed.value.length !== 1) return { ok: false, error: "Nama tag baru harus satu tag, maksimal 30 karakter." };
  return renameTag(from.trim(), parsed.value[0]);
}

export async function deleteTopicTag(formData: FormData): Promise<TopicActionResult> {
  const { allowed } = await requireAdminAccess("topics.manage");
  if (!allowed) return { ok: false, error: PERMISSION_DENIED_MESSAGE };
  const from = formData.get("from");
  if (typeof from !== "string" || !from.trim()) return { ok: false, error: "Tag tidak valid. Muat ulang daftar tag." };
  return removeUnusedTag(from.trim());
}
