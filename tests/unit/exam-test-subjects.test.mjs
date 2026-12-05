import assert from "node:assert/strict";
import { test } from "node:test";
import { formatSubjectLabel, summarizeTestSubjects } from "../../src/lib/exam-test-subjects.mjs";

// Soal "1" dan "2" milik mapel matematika; "3" dan "4" dua mapel AGAMA dengan nama sama tetapi tag berbeda.
const topics = new Map([
  ["1", { topicId: "10", name: "Matematika", tags: ["Kelas X"] }],
  ["2", { topicId: "11", name: "IPA", tags: [] }],
  ["3", { topicId: "20", name: "AGAMA", tags: ["Kelas X"] }],
  ["4", { topicId: "21", name: "AGAMA", tags: ["Kelas XI"] }],
  ["5", { topicId: "10", name: "Matematika", tags: ["Kelas X"] }],
]);

test("menghitung soal per mapel dan mengurutkan dari yang terbanyak", () => {
  const result = summarizeTestSubjects(["1", "2", "1", "5"], topics);
  assert.deepEqual(result, [
    { topicId: "10", name: "Matematika", tags: ["Kelas X"], count: 3 },
    { topicId: "11", name: "IPA", tags: [], count: 1 },
  ]);
});

test("mapel dengan nama sama tetapi tag berbeda tampil sebagai mapel terpisah", () => {
  const result = summarizeTestSubjects(["3", "4", "4"], topics);
  assert.deepEqual(result.map((item) => [item.topicId, item.tags, item.count]), [
    ["21", ["Kelas XI"], 2],
    ["20", ["Kelas X"], 1],
  ]);
});

test("soal yang tidak ada di bank dilewati", () => {
  assert.deepEqual(summarizeTestSubjects(["99"], topics), []);
});

test("label mapel menyertakan tag", () => {
  assert.equal(formatSubjectLabel({ name: "AGAMA", tags: ["Kelas X", "Semester 1"] }), "AGAMA · Kelas X, Semester 1");
  assert.equal(formatSubjectLabel({ name: "IPA", tags: [] }), "IPA");
});
