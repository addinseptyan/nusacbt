import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";

import { lockActiveAdminSession, PERMISSION_DENIED_MESSAGE } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { validDataId } from "@/lib/class-validation.mjs";
import { getPostgresPool } from "@/lib/postgres";
import { MAX_DOCX_BYTES, QuestionDocxError, readQuestionDocxDrafts } from "@/lib/question-docx.mjs";
import { buildReviewedQuestionImport } from "@/lib/question-import-review.mjs";
import type { QuestionImportPart, QuestionImportPreview, QuestionImportReviewQuestion } from "@/lib/question-import-types";

import { formatTopicLabel } from "@/lib/topic-validation.mjs";

class ImportProblem extends Error {}
type ParsedQuestion = Awaited<ReturnType<typeof readQuestionDocxDrafts>>[number];
type Upload = { topicId: string; fileHash: string; questions: ParsedQuestion[] };
type Topic = { id: string; name: string; tags: string[] };
type ReadyPart = { text: string; rich: unknown; image: { data: Buffer; mime: string } | null; imageIndex?: number | null };
type ReadyQuestion = { number: number; prompt: ReadyPart; options: ReadyPart[]; correctOption: string };

async function readUpload(form: FormData): Promise<Upload> {
  if (["topicId", "file"].some((key) => form.getAll(key).length !== 1)) throw new ImportProblem("Kategori atau file ganda/tidak valid.");
  const topicId = validDataId(form.get("topicId"));
  if (!topicId) throw new ImportProblem("Pilih topik atau mata pelajaran yang valid.");
  const file = form.get("file");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".docx")) throw new ImportProblem("Pilih file Word .docx dari template NusaCBT.");
  if (!file.size || file.size > MAX_DOCX_BYTES) throw new ImportProblem("Ukuran file harus lebih dari 0 dan maksimal 6 MiB.");
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.length !== file.size || bytes.length > MAX_DOCX_BYTES) throw new ImportProblem("File tidak dapat dibaca atau terlalu besar.");
  const questions = await readQuestionDocxDrafts(bytes);
  return { topicId, fileHash: createHash("sha256").update(bytes).digest("hex"), questions };
}

function previewToken(adminId: string, upload: Upload, operationId: string) {
  // The token binds the editable review to its source upload, category, admin,
  // and operation. The final idempotency hash additionally binds all edits.
  return createHash("sha256").update(JSON.stringify({ schema: 3, adminId, fileHash: upload.fileHash, topicId: upload.topicId, operationId })).digest("hex");
}

function requestHash(adminId: string, upload: Upload, operationId: string, review: QuestionImportReviewQuestion[]) {
  return createHash("sha256").update(JSON.stringify({
    schema: 4, adminId, fileHash: upload.fileHash, topicId: upload.topicId, operationId, review,
  })).digest("hex");
}

async function selectTopic(client: PoolClient, id: string, lock: boolean): Promise<Topic> {
  const result = await client.query<Topic>(`SELECT id::text AS id, name, tags FROM question_topics WHERE id=$1::bigint ${lock ? "FOR SHARE" : ""}`, [id]);
  if (!result.rows[0]) throw new ImportProblem("Kategori tidak ditemukan atau sudah dihapus. Muat ulang halaman.");
  return result.rows[0];
}

function previewPart(part: ParsedQuestion["prompt"], id: string, sourceIndex: number | null = null): QuestionImportPart {
  return {
    id, sourceIndex, text: part.text, rich: part.rich,
    imageUrl: part.image ? `data:${part.image.mime};base64,${part.image.data.toString("base64")}` : null,
    imageIndex: part.image ? (part.imageIndex ?? null) : null,
  };
}

function previewQuestion(question: ParsedQuestion) {
  const options = question.options.map((part, index) => previewPart(part, `source-${question.number}-${index}`, index));
  while (options.length < 5) {
    const index = options.length;
    options.push({ id: `blank-${question.number}-${index}`, sourceIndex: null, text: "", rich: null, imageUrl: null });
  }
  return {
    number: question.number,
    prompt: previewPart(question.prompt, `prompt-${question.number}`),
    options,
    correctIndex: question.correctIndex,
    issues: question.issues,
    reviewed: question.issues.length === 0,
    included: true,
  };
}

export async function previewQuestionImport(form: FormData, adminId: string): Promise<QuestionImportPreview> {
  const upload = await readUpload(form);
  const client = await getPostgresPool().connect();
  try {
    const topic = await selectTopic(client, upload.topicId, false);
    const operationId = randomUUID();
    return {
      operationId, topicId: topic.id, topicName: formatTopicLabel(topic),
      token: previewToken(adminId, upload, operationId),
      questions: upload.questions.map(previewQuestion),
    };
  } finally { client.release(); }
}

async function insertQuestion(client: PoolClient, topicId: string, question: ReadyQuestion) {
  const parts = [question.prompt, ...question.options];
  const prefixes = ["prompt", "option_a", "option_b", "option_c", "option_d", "option_e"];
  const columns = ["topic_id", "correct_option"];
  const values: unknown[] = [topicId, question.correctOption];
  for (const [index, part] of parts.entries()) {
    columns.push(`${prefixes[index]}_text`, `${prefixes[index]}_rich`, `${prefixes[index]}_image`, `${prefixes[index]}_image_mime`);
    values.push(part.text, part.rich === null ? null : JSON.stringify(part.rich), part.image?.data ?? null, part.image?.mime ?? null);
  }
  columns.push("prompt_image_index");
  values.push(question.prompt.image ? (question.prompt.imageIndex ?? null) : null);
  const placeholders = values.map((_, index) => `$${index + 1}`);
  await client.query(`INSERT INTO question_bank (${columns.join(", ")}) VALUES (${placeholders.join(", ")})`, values);
}

export async function applyQuestionImport(form: FormData, adminId: string) {
  if (["previewToken", "operationId", "reviewQuestions"].some((key) => form.getAll(key).length !== 1)) throw new ImportProblem("Pratinjau tidak valid; periksa ulang file.");
  const expectedToken = form.get("previewToken");
  const operationId = form.get("operationId");
  const reviewJson = form.get("reviewQuestions");
  if (typeof expectedToken !== "string" || !/^[0-9a-f]{64}$/.test(expectedToken) || typeof operationId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(operationId) || typeof reviewJson !== "string") {
    throw new ImportProblem("Pratinjau tidak valid; periksa ulang file.");
  }
  const upload = await readUpload(form);
  if (previewToken(adminId, upload, operationId) !== expectedToken) {
    throw new ImportProblem("File atau kategori berbeda dari pratinjau. Jika pernah menekan Simpan, periksa Manajemen Soal sebelum membuat pratinjau baru.");
  }
  const reviewResult = buildReviewedQuestionImport(reviewJson, upload.questions, upload.topicId);
  if (!reviewResult.ok) throw new ImportProblem(reviewResult.error);
  const readyQuestions = reviewResult.questions as ReadyQuestion[];
  const finalRequestHash = requestHash(adminId, upload, operationId, reviewResult.review as QuestionImportReviewQuestion[]);

  const client = await getPostgresPool().connect();
  try {
    await client.query("BEGIN");
    const active = await lockActiveAdminSession(client);
    if (!active || active.id !== adminId) throw new ImportProblem("Sesi admin sudah berakhir. Masuk kembali dan periksa ulang file.");
    if (!adminHasPermission(active, "questions.import")) throw new ImportProblem(PERMISSION_DENIED_MESSAGE);
    async function previousResult() {
      const previous = await client.query<{ request_hash: string; admin_id: string | null; question_count: number }>(
        "SELECT request_hash,admin_id::text AS admin_id,question_count FROM question_import_batches WHERE operation_id=$1::uuid FOR SHARE", [operationId],
      );
      const row = previous.rows[0];
      if (!row) return null;
      if (row.request_hash !== finalRequestHash || row.admin_id !== adminId || row.question_count !== readyQuestions.length) throw new ImportProblem("Pratinjau impor tidak cocok dengan hasil yang sudah ada.");
      return row;
    }
    // Check a committed operation before looking up the category. Retrying an
    // identical edited review must remain idempotent if its category changed.
    let previous = await previousResult();
    if (previous) {
      const stillActive = await lockActiveAdminSession(client);
      if (!stillActive || stillActive.id !== adminId) throw new ImportProblem("Sesi admin telah berakhir. Masuk kembali untuk memeriksa hasil impor.");
      await client.query("COMMIT");
      return { count: previous.question_count, alreadySaved: true };
    }
    const topic = await selectTopic(client, upload.topicId, true);
    const batch = await client.query(
      `INSERT INTO question_import_batches (operation_id, topic_id, admin_id, request_hash, question_count)
       VALUES ($1::uuid,$2::bigint,$3::bigint,$4,$5) ON CONFLICT (operation_id) DO NOTHING RETURNING operation_id`,
      [operationId, topic.id, adminId, finalRequestHash, readyQuestions.length],
    );
    if (!batch.rowCount) {
      // A concurrent request with this ID may have committed while INSERT waited.
      previous = await previousResult();
      if (!previous) throw new ImportProblem("Pratinjau impor tidak cocok dengan hasil yang sudah ada.");
      const stillActive = await lockActiveAdminSession(client);
      if (!stillActive || stillActive.id !== adminId) throw new ImportProblem("Sesi admin telah berakhir. Masuk kembali untuk memeriksa hasil impor.");
      await client.query("COMMIT");
      return { count: previous.question_count, alreadySaved: true };
    }
    for (const question of readyQuestions) await insertQuestion(client, topic.id, question);
    const beforeCommit = await lockActiveAdminSession(client);
    if (!beforeCommit || beforeCommit.id !== adminId) throw new ImportProblem("Sesi admin telah berakhir. Impor dibatalkan.");
    await client.query("COMMIT");
    return { count: readyQuestions.length, alreadySaved: false };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error instanceof ImportProblem || error instanceof QuestionDocxError) throw error;
    if (typeof error === "object" && error !== null && "code" in error && ["23503", "23001", "40001", "40P01"].includes(String(error.code))) throw new ImportProblem("Data berubah saat impor. Tidak ada soal disimpan; periksa ulang file dan kategori.");
    throw error;
  } finally { client.release(); }
}

export function questionImportError(error: unknown, saving: boolean) {
  if (error instanceof ImportProblem || error instanceof QuestionDocxError) return error.message;
  return saving ? "Hasil penyimpanan belum dapat dipastikan. Periksa Manajemen Soal; coba simpan lagi pratinjau yang sama tanpa mengubah soal atau pilihan." : "Pratinjau belum dapat dibuat. Periksa koneksi, file, dan migrasi, lalu coba lagi.";
}
