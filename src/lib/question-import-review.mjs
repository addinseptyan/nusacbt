import { legacyToRich, richToPlain, sanitizeRichDocument } from "./question-rich.mjs";
import { validateQuestionContent, validateQuestionDraft } from "./question-validation.mjs";

const LETTERS = "ABCDE";
const MAX_REVIEW_BYTES = 6 * 1024 * 1024;
const MAX_OPTIONS_IN_DRAFT = 620;

/** @typedef {{ok:true, questions:Array<any>, review:Array<Record<string, unknown>>}|{ok:false, error:string}} ReviewResult */

/** @param {string} message @returns {{ok:false, error:string}} */
function invalid(message) {
  return { ok: false, error: message };
}
function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function hasOnlyKeys(value, keys) {
  return Object.keys(value).every((key) => keys.includes(key));
}

/**
 * A rich document sent by the review editor is sanitized with the same rules as
 * saved questions. Its plain text is derived here, never trusted from the client.
 * @returns {{doc: any, text: string} | null | false} null when absent, false when invalid
 */
function trustedRich(raw) {
  if (raw === undefined || raw === null) return null;
  try {
    const doc = sanitizeRichDocument(raw);
    return { doc, text: richToPlain(doc) };
  } catch {
    return false;
  }
}

/**
 * Validate the client-edited review against the DOCX parsed again on save.
 * Images always come from that trusted parse. Rich documents come from the
 * review editor and are sanitized; when absent, plain text falls back to legacy.
 * @param {unknown} raw JSON string from the server action
 * @param {Array<any>} sourceQuestions tolerant parser results
 * @param {unknown} topicId
 * @returns {ReviewResult}
 */
export function buildReviewedQuestionImport(raw, sourceQuestions, topicId) {
  if (typeof raw !== "string" || new TextEncoder().encode(raw).length > MAX_REVIEW_BYTES) {
    return invalid("Perubahan pratinjau terlalu besar. Ringkas isi soal atau bagi dokumen menjadi beberapa file.");
  }
  let input;
  try { input = JSON.parse(raw); } catch { return invalid("Data penyuntingan pratinjau tidak valid. Periksa ulang file."); }
  if (!Array.isArray(input) || input.length !== sourceQuestions.length || input.length > 100) {
    return invalid("Daftar draf berubah atau tidak cocok dengan file. Buat pratinjau ulang.");
  }

  /** @type {Array<Record<string, unknown>>} */
  const normalizedReview = [];
  /** @type {Array<any>} */
  const questions = [];
  let includedCount = 0;

  for (const [position, item] of input.entries()) {
    const expectedNumber = position + 1;
    const source = sourceQuestions[position];
    if (!isObject(item) || !hasOnlyKeys(item, ["number", "included", "reviewed", "prompt", "promptRich", "options", "correctIndex"]) ||
      item.number !== expectedNumber || typeof item.included !== "boolean" || typeof item.reviewed !== "boolean" ||
      typeof item.prompt !== "string" || !Array.isArray(item.options) || item.options.length > MAX_OPTIONS_IN_DRAFT ||
      !(item.correctIndex === null || (Number.isSafeInteger(item.correctIndex) && item.correctIndex >= 0 && item.correctIndex < MAX_OPTIONS_IN_DRAFT))) {
      return invalid(`Data penyuntingan Soal ke-${expectedNumber} tidak valid. Periksa ulang pratinjau.`);
    }
    const promptRich = trustedRich(item.promptRich);
    if (promptRich === false) return invalid(`Format isi soal ke-${expectedNumber} tidak dapat dibaca. Periksa ulang pratinjau.`);
    const promptText = promptRich ? promptRich.text : item.prompt;
    if (promptText.length > 20000 || !promptText.isWellFormed()) {
      return invalid(`Isi soal ke-${expectedNumber} terlalu panjang atau tidak valid.`);
    }

    /** @type {Set<number>} */
    const usedSourceIndexes = new Set();
    const choices = [];
    for (const [choiceIndex, choice] of item.options.entries()) {
      if (!isObject(choice) || !hasOnlyKeys(choice, ["sourceIndex", "text", "rich"]) ||
        typeof choice.text !== "string") {
        return invalid(`Pilihan ke-${choiceIndex + 1} pada Soal ke-${expectedNumber} tidak valid.`);
      }
      const choiceRich = trustedRich(choice.rich);
      if (choiceRich === false) return invalid(`Format pilihan ke-${choiceIndex + 1} pada Soal ke-${expectedNumber} tidak dapat dibaca.`);
      const text = choiceRich ? choiceRich.text : choice.text;
      if (text.length > 10000 || !text.isWellFormed()) {
        return invalid(`Pilihan ke-${choiceIndex + 1} pada Soal ke-${expectedNumber} terlalu panjang atau tidak valid.`);
      }
      const sourceIndex = choice.sourceIndex;
      if (!(sourceIndex === null || (Number.isSafeInteger(sourceIndex) && sourceIndex >= 0 && sourceIndex < source.options.length))) {
        return invalid(`Sumber pilihan pada Soal ke-${expectedNumber} tidak cocok dengan file.`);
      }
      if (sourceIndex !== null) {
        if (usedSourceIndexes.has(sourceIndex)) return invalid(`Sumber pilihan ganda pada Soal ke-${expectedNumber} tidak valid.`);
        usedSourceIndexes.add(sourceIndex);
      }
      choices.push({ sourceIndex, text, ...(choiceRich ? { rich: choiceRich.doc } : {}) });
    }

    const normalized = {
      number: expectedNumber,
      included: item.included,
      reviewed: item.reviewed,
      prompt: promptText,
      ...(promptRich ? { promptRich: promptRich.doc } : {}),
      options: choices,
      correctIndex: item.correctIndex,
    };
    normalizedReview.push(normalized);
    if (!item.included) continue;

    includedCount++;
    if (source.issues.length && !item.reviewed) {
      return invalid(`Soal ke-${expectedNumber} memiliki catatan format. Periksa catatan pada kartu, lalu tandai sudah ditinjau atau keluarkan soal tersebut.`);
    }
    if (choices.length !== 5) return invalid(`Soal ke-${expectedNumber} harus memiliki tepat lima pilihan jawaban A–E.`);
    if (!Number.isSafeInteger(item.correctIndex) || item.correctIndex < 0 || item.correctIndex >= 5) {
      return invalid(`Soal ke-${expectedNumber} harus memiliki tepat satu kunci jawaban A–E.`);
    }

    const draft = validateQuestionDraft({
      topicId,
      prompt: promptText,
      options: choices.map((choice) => choice.text),
      correctOption: LETTERS[item.correctIndex],
    });
    if (!draft.ok) return invalid(`Soal ke-${expectedNumber}: ${draft.error}`);

    const promptImage = source.prompt.image;
    const parts = choices.map((choice) => choice.sourceIndex === null ? null : source.options[choice.sourceIndex]);
    const imageSlots = [promptImage, ...parts.map((part) => part?.image ?? null)].map(Boolean);
    const complete = validateQuestionContent(draft.value, imageSlots);
    if (!complete.ok) return invalid(`Soal ke-${expectedNumber}: ${complete.error}`);

    const resolvedPromptRich = promptRich
      ? promptRich.doc
      : draft.value.prompt === source.prompt.text ? source.prompt.rich : legacyToRich(draft.value.prompt);
    // Posisi gambar dihitung dari DOCX asli. Jika pengguna menambah atau menghapus blok di pratinjau, indeks dijepit ke jumlah blok yang ada.
    const promptBlockCount = Array.isArray(resolvedPromptRich?.content) ? resolvedPromptRich.content.length : 0;
    const promptImageIndex = promptImage && Number.isSafeInteger(source.prompt.imageIndex)
      ? Math.min(source.prompt.imageIndex, promptBlockCount)
      : null;
    const options = choices.map((choice, index) => {
      const sourcePart = choice.sourceIndex === null ? null : source.options[choice.sourceIndex];
      const text = draft.value.options[index];
      let rich;
      if (choice.rich) rich = choice.rich;
      else rich = sourcePart && text === sourcePart.text ? sourcePart.rich : legacyToRich(text);
      return { text, rich, image: sourcePart?.image ?? null };
    });
    questions.push({
      number: expectedNumber,
      prompt: { text: draft.value.prompt, rich: resolvedPromptRich, image: promptImage, imageIndex: promptImageIndex },
      options,
      correctOption: LETTERS[item.correctIndex],
    });
  }

  if (!includedCount) return invalid("Sertakan setidaknya satu soal sebelum menyimpan impor.");
  return { ok: true, questions, review: normalizedReview };
}
