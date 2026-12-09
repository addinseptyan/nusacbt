import assert from "node:assert/strict";
import { test } from "node:test";

import { formatCountdown } from "../../src/lib/participant-lock-format.mjs";

test("hitung mundur ditampilkan sebagai menit:detik", () => {
  assert.equal(formatCountdown(900), "15:00");
  assert.equal(formatCountdown(65), "1:05");
  assert.equal(formatCountdown(9), "0:09");
  assert.equal(formatCountdown(0), "0:00");
});

test("nilai tidak valid atau negatif tidak menghasilkan teks aneh", () => {
  assert.equal(formatCountdown(-5), "0:00");
  assert.equal(formatCountdown(Number.NaN), "0:00");
  assert.equal(formatCountdown(Number.POSITIVE_INFINITY), "0:00");
  assert.equal(formatCountdown(59.9), "0:59");
});
