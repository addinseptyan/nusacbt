import test from "node:test";
import assert from "node:assert/strict";

import { buildReviewedQuestionImport } from "../../src/lib/question-import-review.mjs";
import { legacyToRich } from "../../src/lib/question-rich.mjs";

function sourceQuestion(number = 1) {
  return {
    number,
    prompt: { text: `Prompt ${number}`, rich: legacyToRich(`Prompt ${number}`), image: null },
    options: ["A", "B", "C", "D", "E"].map((letter) => ({ text: `Option ${letter}`, rich: legacyToRich(`Option ${letter}`), image: null })),
    keys: ["0", "1", "0", "0", "0"],
    correctIndex: 1,
    issues: [],
  };
}
function reviewQuestion(number = 1, overrides = {}) {
  return {
    number,
    included: true,
    reviewed: true,
    prompt: `Prompt ${number}`,
    options: ["A", "B", "C", "D", "E"].map((letter, sourceIndex) => ({ sourceIndex, text: `Option ${letter}` })),
    correctIndex: 1,
    ...overrides,
  };
}

function run(questions, source = [sourceQuestion()]) {
  return buildReviewedQuestionImport(JSON.stringify(questions), source, "17");
}

test("edited text produces a normalized five-choice import with one selected key", () => {
  const input = reviewQuestion(1, { prompt: "  Updated prompt  ", options: [
    { sourceIndex: 0, text: "Alpha" }, { sourceIndex: 1, text: "Beta" }, { sourceIndex: 2, text: "Gamma" },
    { sourceIndex: 3, text: "Delta" }, { sourceIndex: 4, text: "Epsilon" },
  ], correctIndex: 2 });
  const result = run([input]);
  assert.equal(result.ok, true);
  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].prompt.text, "Updated prompt");
  assert.equal(result.questions[0].prompt.rich.content[0].content[0].text, "Updated prompt");
  assert.equal(result.questions[0].options[0].text, "Alpha");
  assert.equal(result.questions[0].options[0].rich.content[0].content[0].text, "Alpha");
  assert.equal(result.questions[0].correctOption, "C");
  assert.deepEqual(result.review[0].options[0], { sourceIndex: 0, text: "Alpha" });
});

test("unchanged rich text is preserved, and a source image can satisfy an otherwise empty field", () => {
  const image = { data: Buffer.from("fake-image"), mime: "image/png" };
  const source = [sourceQuestion()];
  source[0].prompt = { text: "", rich: null, image };
  source[0].options[0] = { text: "", rich: null, image };
  const input = reviewQuestion(1, { prompt: "", options: [
    { sourceIndex: 0, text: "" }, ...[1, 2, 3, 4].map((sourceIndex) => ({ sourceIndex, text: `Option ${"ABCDE"[sourceIndex]}` })),
  ] });
  const result = run([input], source);
  assert.equal(result.ok, true);
  assert.equal(result.questions[0].prompt.image, image);
  assert.equal(result.questions[0].options[0].image, image);
  assert.equal(result.questions[0].prompt.rich, source[0].prompt.rich);
});

test("included questions require five choices, one A-E key, and text or image in every field", () => {
  const missingChoice = reviewQuestion(1, { options: reviewQuestion().options.slice(0, 4) });
  assert.match(run([missingChoice]).error, /tepat lima pilihan/);

  const missingKey = reviewQuestion(1, { correctIndex: null });
  assert.match(run([missingKey]).error, /tepat satu kunci/);

  const missingPrompt = reviewQuestion(1, { prompt: "" });
  assert.match(run([missingPrompt]).error, /Isi soal harus berisi teks atau gambar/);

  const missingOption = reviewQuestion(1, { options: [
    { sourceIndex: 0, text: "" }, ...[1, 2, 3, 4].map((sourceIndex) => ({ sourceIndex, text: `Option ${"ABCDE"[sourceIndex]}` })),
  ] });
  assert.match(run([missingOption]).error, /Pilihan A harus berisi teks atau gambar/);
});

test("a question with parser warnings must be acknowledged or excluded", () => {
  const source = [sourceQuestion()];
  source[0].issues = [{ id: "warning-1", field: "structure", message: "Kolom Jenis tidak terbaca." }];
  assert.match(run([reviewQuestion(1, { reviewed: false })], source).error, /memiliki catatan format/);
  assert.equal(run([reviewQuestion(1, { reviewed: true })], source).ok, true);
  assert.match(run([reviewQuestion(1, { included: false, reviewed: false })], source).error, /setidaknya satu soal/);
});

test("excluded drafts are not validated for import; source references cannot be duplicated or forged", () => {
  const valid = reviewQuestion(1);
  const excluded = reviewQuestion(2, { included: false, prompt: "", options: [], correctIndex: null });
  const result = run([valid, excluded], [sourceQuestion(1), sourceQuestion(2)]);
  assert.equal(result.ok, true);
  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].number, 1);

  const duplicateSource = reviewQuestion(1, { options: [
    { sourceIndex: 0, text: "A" }, { sourceIndex: 0, text: "B" }, { sourceIndex: 2, text: "C" },
    { sourceIndex: 3, text: "D" }, { sourceIndex: 4, text: "E" },
  ] });
  assert.match(run([duplicateSource]).error, /Sumber pilihan ganda/);

  const forgedSource = reviewQuestion(1, { options: [
    { sourceIndex: 900, text: "A" }, ...[1, 2, 3, 4].map((sourceIndex) => ({ sourceIndex, text: `Option ${"ABCDE"[sourceIndex]}` })),
  ] });
  assert.match(run([forgedSource]).error, /tidak cocok dengan file/);
});

test("malformed or oversized review payloads are rejected", () => {
  assert.match(buildReviewedQuestionImport("{", [sourceQuestion()], "17").error, /tidak valid/);
  assert.match(buildReviewedQuestionImport("x".repeat(6 * 1024 * 1024 + 1), [sourceQuestion()], "17").error, /terlalu besar/);
  assert.match(buildReviewedQuestionImport(JSON.stringify([reviewQuestion(2)]), [sourceQuestion()], "17").error, /tidak valid/);
});

test("dokumen rich hasil penyuntingan dipakai dan teks diturunkan dari dokumen, bukan dari klien", () => {
  const boldPrompt = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Halo dunia", marks: [{ type: "bold" }] }] }] };
  const input = reviewQuestion(1, { prompt: "teks palsu dari klien", promptRich: boldPrompt });
  const result = run([input]);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.questions[0].prompt.text, "Halo dunia");
  assert.deepEqual(result.questions[0].prompt.rich.content[0].content[0].marks, [{ type: "bold" }]);
});

test("dokumen rich yang tidak dapat dibaca ditolak dengan pesan Indonesia", () => {
  const result = run([reviewQuestion(1, { promptRich: "bukan dokumen" })]);
  assert.equal(result.ok, false);
  assert.match(result.error, /Format isi soal ke-1 tidak dapat dibaca/);
});

test("posisi gambar prompt dari DOCX dipertahankan, dan dijepit ke jumlah blok bila pratinjau mengubah isi", () => {
  const image = { data: Buffer.from("fake-image"), mime: "image/png" };
  const source = [sourceQuestion()];
  source[0].prompt = { ...source[0].prompt, image, imageIndex: 0 };
  let result = run([reviewQuestion(1)], source);
  assert.equal(result.ok, true);
  assert.equal(result.questions[0].prompt.imageIndex, 0);

  // Satu blok teks saja: indeks yang lebih besar dari jumlah blok jatuh ke akhir soal.
  source[0].prompt.imageIndex = 9;
  result = run([reviewQuestion(1)], source);
  assert.equal(result.questions[0].prompt.imageIndex, 1);

  // Tanpa gambar, tidak ada posisi yang disimpan.
  source[0].prompt = { ...source[0].prompt, image: null, imageIndex: 0 };
  result = run([reviewQuestion(1)], source);
  assert.equal(result.questions[0].prompt.imageIndex, null);
});
