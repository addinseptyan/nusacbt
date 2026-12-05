import assert from "node:assert/strict";
import { test } from "node:test";
import { replaceTagInList, summarizeTagUsage } from "../../src/lib/topic-tags.mjs";

test("rekap tag menghitung pemakaian tanpa memperhatikan huruf besar-kecil", () => {
  const usage = summarizeTagUsage([
    { tags: ["Kelas X", "Semester 1"] },
    { tags: ["kelas x"] },
    { tags: [] },
    { tags: null },
  ]);
  assert.deepEqual(usage, [
    { tag: "Kelas X", count: 2 },
    { tag: "Semester 1", count: 1 },
  ]);
});

test("ganti nama tag mengubah tag dan menghitung ulang signature", () => {
  const result = replaceTagInList(["Kelas X", "Semester 1"], "Kelas X", "Kelas 10");
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, ["Kelas 10", "Semester 1"]);
  assert.equal(result.signature, ["kelas 10", "semester 1"].join("\x1f"));
});

test("ganti tag ke tag yang sudah ada menggabungkan keduanya tanpa duplikat", () => {
  const result = replaceTagInList(["Kelas X", "kelas 10"], "Kelas X", "Kelas 10");
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, ["kelas 10"]);
});

test("hapus tag (tanpa tag pengganti) membuang tag dari daftar", () => {
  const result = replaceTagInList(["Kelas X", "Semester 1"], "semester 1", null);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, ["Kelas X"]);
  assert.equal(replaceTagInList(["Kelas X"], "Kelas X", "").value.length, 0);
});

test("tag pengganti yang tidak valid ditolak", () => {
  const tooLong = "x".repeat(31);
  const result = replaceTagInList(["Kelas X"], "Kelas X", tooLong);
  assert.equal(result.ok, false);
});
