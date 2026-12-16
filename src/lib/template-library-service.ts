import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { PoolClient } from "pg";

import { getPostgresPool } from "@/lib/postgres";
import { MAX_TEMPLATE_BYTES, TEMPLATE_KINDS, validateTemplateUpload } from "@/lib/template-file-validation.mjs";

export type TemplateKind = "soal" | "peserta";

export function parseTemplateKind(value: unknown): TemplateKind | null {
  return value === "soal" || value === "peserta" ? value : null;
}

export type TemplateVersion = {
  id: string;
  kind: TemplateKind;
  versionNo: number;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  note: string;
  isActive: boolean;
  uploadedAt: string;
  uploadedBy: string | null;
};

export type TemplateFileResult = { ok: true; data: Uint8Array; fileName: string; mime: string } | { ok: false; error: string };

export type TemplateMutationResult = { ok: true; message: string } | { ok: false; error: string; sessionExpired?: boolean };

const BUILTIN_NOTE = "Bawaan aplikasi";

function lockKey(kind: TemplateKind) {
  return `nusacbt:template-library:${kind}`;
}

// Versi bawaan diambil dari public/templates saat jenis belum punya versi di database.
// Dijalankan di dalam transaksi yang sudah mengunci jenis tersebut.
async function ensureBuiltinWithClient(client: PoolClient, kind: TemplateKind) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey(kind)]);
  const existing = await client.query("SELECT 1 FROM template_files WHERE kind = $1 LIMIT 1", [kind]);
  if (existing.rowCount) return;
  const spec = TEMPLATE_KINDS[kind];
  const root = process.env.NUSACBT_INTERNAL_PROJECT_ROOT || process.cwd();
  const bytes = new Uint8Array(await readFile(join(root, "public", "templates", spec.fallbackFile)));
  const checked = validateTemplateUpload({ kind, fileName: spec.fallbackFile, bytes });
  if (!checked.ok) throw new Error(`Template bawaan tidak valid: ${checked.error}`);
  await client.query(
    `INSERT INTO template_files(kind, version_no, file_name, mime, size_bytes, sha256, content, note, is_active, uploaded_by)
     VALUES($1, 1, $2, $3, $4, $5, $6, $7, true, NULL)`,
    [kind, checked.fileName, checked.mime, checked.sizeBytes, checked.sha256, Buffer.from(bytes), BUILTIN_NOTE],
  );
}

export async function listTemplateVersions(kind: TemplateKind): Promise<TemplateVersion[]> {
  const pool = getPostgresPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await ensureBuiltinWithClient(client, kind);
    const rows = await client.query<TemplateVersion>(
      `SELECT t.id::text AS id, t.kind, t.version_no AS "versionNo", t.file_name AS "fileName",
         t.size_bytes AS "sizeBytes", t.sha256, t.note, t.is_active AS "isActive",
         to_char(t.uploaded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "uploadedAt",
         a.username AS "uploadedBy"
       FROM template_files t LEFT JOIN admin_users a ON a.id = t.uploaded_by
       WHERE t.kind = $1 ORDER BY t.version_no DESC`,
      [kind],
    );
    await client.query("COMMIT");
    return rows.rows;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Dipakai tautan unduh publik: selalu mengirim versi yang aktif. Jika jenis
// belum punya versi, versi bawaan dibuat dulu di transaksi yang sama.
export async function loadActiveTemplateFile(kind: TemplateKind): Promise<TemplateFileResult> {
  const client = await getPostgresPool().connect();
  try {
    await client.query("BEGIN");
    await ensureBuiltinWithClient(client, kind);
    const row = await client.query<{ fileName: string; mime: string; content: Buffer }>(
      `SELECT file_name AS "fileName", mime, content FROM template_files WHERE kind = $1 AND is_active`,
      [kind],
    );
    await client.query("COMMIT");
    const item = row.rows[0];
    if (!item) return { ok: false, error: "Template belum tersedia." };
    return { ok: true, data: new Uint8Array(item.content), fileName: item.fileName, mime: item.mime };
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    return { ok: false, error: "Template tidak dapat dimuat." };
  } finally {
    client.release();
  }
}

export async function loadTemplateVersionFile(id: string): Promise<TemplateFileResult> {
  const client = await getPostgresPool().connect();
  try {
    const row = await client.query<{ fileName: string; mime: string; content: Buffer }>(
      `SELECT file_name AS "fileName", mime, content FROM template_files WHERE id = $1::bigint`,
      [id],
    );
    const item = row.rows[0];
    if (!item) return { ok: false, error: "Versi template tidak ditemukan." };
    return { ok: true, data: new Uint8Array(item.content), fileName: item.fileName, mime: item.mime };
  } finally {
    client.release();
  }
}

export async function uploadTemplateVersion(input: {
  kind: TemplateKind;
  fileName: string;
  bytes: Uint8Array;
  note: string;
  activate: boolean;
  adminId: string;
}): Promise<TemplateMutationResult> {
  const checked = validateTemplateUpload({ kind: input.kind, fileName: input.fileName, bytes: input.bytes });
  if (!checked.ok) return { ok: false, error: checked.error ?? "File template tidak valid." };
  const note = input.note.trim();
  if (note.length > 300) return { ok: false, error: "Catatan maksimal 300 karakter." };
  if (input.bytes.byteLength > MAX_TEMPLATE_BYTES) return { ok: false, error: "Ukuran file maksimal 5 MB." };
  const client = await getPostgresPool().connect();
  try {
    await client.query("BEGIN");
    await ensureBuiltinWithClient(client, input.kind);
    const admin = await client.query("SELECT 1 FROM admin_users WHERE id = $1::bigint AND is_active FOR SHARE", [input.adminId]);
    if (!admin.rowCount) {
      await client.query("ROLLBACK");
      return { ok: false, error: "Sesi admin telah berakhir. Silakan masuk kembali.", sessionExpired: true };
    }
    if (input.activate) {
      await client.query("UPDATE template_files SET is_active = false WHERE kind = $1 AND is_active", [input.kind]);
    }
    const next = await client.query<{ versionNo: number }>(
      `SELECT (COALESCE(max(version_no), 0) + 1)::int AS "versionNo" FROM template_files WHERE kind = $1`,
      [input.kind],
    );
    const inserted = await client.query<{ versionNo: number }>(
      `INSERT INTO template_files(kind, version_no, file_name, mime, size_bytes, sha256, content, note, is_active, uploaded_by)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::bigint) RETURNING version_no AS "versionNo"`,
      [input.kind, next.rows[0].versionNo, checked.fileName, checked.mime, checked.sizeBytes, checked.sha256,
        Buffer.from(input.bytes), note, input.activate, input.adminId],
    );
    await client.query("COMMIT");
    const label = `Versi ${inserted.rows[0].versionNo}`;
    return { ok: true, message: input.activate ? `${label} diunggah dan dijadikan versi aktif.` : `${label} diunggah.` };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function activateTemplateVersion(id: string, adminId: string): Promise<TemplateMutationResult> {
  const client = await getPostgresPool().connect();
  try {
    await client.query("BEGIN");
    const admin = await client.query("SELECT 1 FROM admin_users WHERE id = $1::bigint AND is_active FOR SHARE", [adminId]);
    if (!admin.rowCount) {
      await client.query("ROLLBACK");
      return { ok: false, error: "Sesi admin telah berakhir. Silakan masuk kembali.", sessionExpired: true };
    }
    const target = await client.query<{ kind: TemplateKind; versionNo: number; isActive: boolean }>(
      `SELECT kind, version_no AS "versionNo", is_active AS "isActive" FROM template_files WHERE id = $1::bigint FOR UPDATE`,
      [id],
    );
    const row = target.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      return { ok: false, error: "Versi template tidak ditemukan." };
    }
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey(row.kind)]);
    if (row.isActive) {
      await client.query("COMMIT");
      return { ok: true, message: `Versi ${row.versionNo} sudah aktif.` };
    }
    await client.query("UPDATE template_files SET is_active = false WHERE kind = $1 AND is_active", [row.kind]);
    await client.query("UPDATE template_files SET is_active = true WHERE id = $1::bigint", [id]);
    await client.query("COMMIT");
    return { ok: true, message: `Versi ${row.versionNo} dijadikan versi aktif.` };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function deleteTemplateVersion(id: string, adminId: string): Promise<TemplateMutationResult> {
  const client = await getPostgresPool().connect();
  try {
    await client.query("BEGIN");
    const admin = await client.query("SELECT 1 FROM admin_users WHERE id = $1::bigint AND is_active FOR SHARE", [adminId]);
    if (!admin.rowCount) {
      await client.query("ROLLBACK");
      return { ok: false, error: "Sesi admin telah berakhir. Silakan masuk kembali.", sessionExpired: true };
    }
    const target = await client.query<{ kind: TemplateKind; versionNo: number; isActive: boolean }>(
      `SELECT kind, version_no AS "versionNo", is_active AS "isActive" FROM template_files WHERE id = $1::bigint FOR UPDATE`,
      [id],
    );
    const row = target.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      return { ok: false, error: "Versi template tidak ditemukan." };
    }
    if (row.isActive) {
      await client.query("ROLLBACK");
      return { ok: false, error: "Versi aktif tidak dapat dihapus. Aktifkan versi lain terlebih dahulu." };
    }
    await client.query("DELETE FROM template_files WHERE id = $1::bigint AND NOT is_active", [id]);
    await client.query("COMMIT");
    return { ok: true, message: `Versi ${row.versionNo} dihapus.` };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
