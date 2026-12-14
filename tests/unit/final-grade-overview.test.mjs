import assert from "node:assert/strict";
import { test } from "node:test";

import { classifyFinalGradeTest, isFinalGradeEligible } from "../../src/lib/final-grade-overview.mjs";

const done = { finished: 1, unfinished: 0, finalized: false };
const fin = { finished: 1, unfinished: 0, finalized: true };

test("tanpa peserta: kosong dan tidak bisa ditetapkan", () => {
  const r = classifyFinalGradeTest([]);
  assert.equal(r.status, "kosong");
  assert.equal(r.eligible, false);
});

test("semua pengerjaan selesai dan belum ada yang ditetapkan: siap", () => {
  const r = classifyFinalGradeTest([done, done, done]);
  assert.equal(r.status, "siap");
  assert.equal(r.eligible, true);
  assert.equal(r.pending, 3);
});

test("sebagian sudah ditetapkan, sisanya siap: sebagian dan tetap bisa ditetapkan", () => {
  const r = classifyFinalGradeTest([fin, done, done]);
  assert.equal(r.status, "sebagian");
  assert.equal(r.eligible, true);
  assert.equal(r.pending, 2);
  assert.equal(r.detail, "1 dari 3 peserta sudah ditetapkan");
});

test("semua sudah ditetapkan: sudah dan tidak bisa dipilih", () => {
  const r = classifyFinalGradeTest([fin, fin]);
  assert.equal(r.status, "sudah");
  assert.equal(r.eligible, false);
});

test("ada pengerjaan belum selesai: belum dan dilewati", () => {
  const r = classifyFinalGradeTest([done, { finished: 0, unfinished: 1, finalized: false }]);
  assert.equal(r.status, "belum");
  assert.equal(r.unfinished, 1);
  assert.equal(r.eligible, false);
});

test("peserta dengan lebih dari satu nilai (belum ditetapkan): tinjau dan dilewati", () => {
  const r = classifyFinalGradeTest([done, { finished: 2, unfinished: 0, finalized: false }, { finished: 3, unfinished: 0, finalized: false }]);
  assert.equal(r.status, "tinjau");
  assert.equal(r.multi, 2);
  assert.equal(r.eligible, false);
  assert.equal(r.detail, "2 peserta punya lebih dari satu nilai");
});

test("peserta dengan lebih dari satu nilai yang sudah ditetapkan tidak memicu tinjau", () => {
  const r = classifyFinalGradeTest([{ finished: 2, unfinished: 0, finalized: true }, done]);
  assert.equal(r.status, "sebagian");
  assert.equal(r.multi, 0);
});

test("tinjau lebih diutamakan daripada belum selesai", () => {
  const r = classifyFinalGradeTest([{ finished: 2, unfinished: 0, finalized: false }, { finished: 0, unfinished: 1, finalized: false }]);
  assert.equal(r.status, "tinjau");
});

test("isFinalGradeEligible hanya untuk siap dan sebagian", () => {
  assert.deepEqual(["siap", "sebagian"].map(isFinalGradeEligible), [true, true]);
  assert.deepEqual(["tinjau", "belum", "kosong", "sudah"].map(isFinalGradeEligible), [false, false, false, false]);
});
