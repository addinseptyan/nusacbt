import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeTestSubjects } from "../../src/lib/exam-test-subjects.mjs";

const topics = new Map([
  ["1", "Matematika"],
  ["2", "IPA"],
  ["3", "Bahasa Indonesia"],
  ["4", "IPA"],
]);

test("menghitung soal per mata pelajaran dan mengurutkan dari yang terbanyak", () => {
  const result = summarizeTestSubjects(["1", "2", "3", "1", "4", "1"], topics);
  assert.deepEqual(result, [
    { name: "Matematika", count: 3 },
    { name: "IPA", count: 2 },
    { name: "Bahasa Indonesia", count: 1 },
  ]);
});

test("jumlah sama diurutkan menurut nama", () => {
  const result = summarizeTestSubjects(["3", "2"], topics);
  assert.deepEqual(result, [
    { name: "Bahasa Indonesia", count: 1 },
    { name: "IPA", count: 1 },
  ]);
});

test("soal yang tidak ada di bank dilewati", () => {
  assert.deepEqual(summarizeTestSubjects(["99", "1"], topics), [{ name: "Matematika", count: 1 }]);
});

test("rancangan tanpa soal menghasilkan daftar kosong", () => {
  assert.deepEqual(summarizeTestSubjects([], topics), []);
});
