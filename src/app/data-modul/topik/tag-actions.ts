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

async function applyTagChange(tag: string, replacement: string): Promise<TopicActionResult> {
  let client: PoolClient | undefined;
  let affected = 0;
  try {
    client = await getPostgresPool().connect();
    await client.query("BEGIN");
    const admin = await lockActiveAdminSession(client);
    if (!admin) throw new TagProblem("Sesi admin sudah berakhir. Masuk kembali sebelum melanjutkan.");
    if (!adminHasPermission(admin, "topics.manage")) throw new TagProblem(PERMISSION_DENIED_MESSAGE);

    // Kunci semua mata pelajaran yang memakai tag ini agar perubahan tidak tumpang tindih.
    const rows = await client.query<{ id: string; name: string; tags: string[]; revision: string }>(
      `SELECT id::text AS id, name, tags, xmin::text AS revision
       FROM question_topics t
       WHERE EXISTS (SELECT 1 FROM unnest(t.tags) AS x(tag) WHERE lower(x.tag) = lower($1))
       ORDER BY id FOR UPDATE`,
      [tag],
    );
    if (!rows.rowCount) throw new TagProblem("Tag sudah tidak ada. Muat ulang daftar tag.", true);

    for (const row of rows.rows) {
      const next = replaceTagInList(row.tags, tag, replacement);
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

    const active = await lockActiveAdminSession(client);
    if (!active || active.id !== admin.id) throw new TagProblem("Sesi admin sudah berakhir. Masuk kembali sebelum melanjutkan.");
    await client.query("COMMIT");
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    if (error instanceof TagProblem) return { ok: false, error: error.message, reload: error.reload };
    if (hasSqlState(error, "23505")) {
      return { ok: false, error: "Setelah tag diubah, ada mata pelajaran yang namanya dan tagnya sama dengan mata pelajaran lain. Ubah dulu mata pelajaran tersebut." };
    }
    if (hasSqlState(error, "23514")) {
      return { ok: false, error: "Ada mata pelajaran yang melebihi 10 tag setelah perubahan ini." };
    }
    return { ok: false, error: "Hasil perubahan belum dapat dipastikan. Periksa koneksi, lalu muat ulang daftar tag sebelum mencoba lagi.", reload: true };
  } finally { client?.release(); }

  revalidatePath("/data-modul/topik");
  revalidatePath("/data-modul/soal");
  revalidatePath("/data-modul/import-soal");
  revalidatePath("/data-modul/export-soal");
  revalidatePath("/data-tes/daftar");
  return {
    ok: true,
    message: `Tag diubah pada ${affected} mata pelajaran.`,
  };
}

export async function renameTopicTag(formData: FormData): Promise<TopicActionResult> {
  const { allowed } = await requireAdminAccess("topics.manage");
  if (!allowed) return { ok: false, error: PERMISSION_DENIED_MESSAGE };
  const from = formData.get("from");
  const to = formData.get("to");
  if (typeof from !== "string" || !from.trim()) return { ok: false, error: "Tag asal tidak valid. Muat ulang daftar tag." };
  const parsed = validateTagList(typeof to === "string" ? to : "", "mata pelajaran / topik");
  if (!parsed.ok || parsed.value.length !== 1) return { ok: false, error: "Nama tag baru harus satu tag, maksimal 30 karakter." };
  return applyTagChange(from.trim(), parsed.value[0]);
}
