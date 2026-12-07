import assert from "node:assert/strict";
import test from "node:test";

import { contentDisposition, sanitizeExportName, xlsxFileName } from "../../src/lib/export-filename.mjs";
import { previewCellText, previewSheets } from "../../src/lib/spreadsheet-preview.mjs";

test("nama file dibersihkan dari karakter berbahaya dan ekstensi ganda", () => {
  assert.equal(sanitizeExportName("Rekap Kelas X/XI: Ganjil?", "x"), "Rekap Kelas X-XI- Ganjil");
  assert.equal(sanitizeExportName("laporan.xlsx", "x"), "laporan");
  assert.equal(sanitizeExportName("laporan.XLSX.xlsx", "x"), "laporan");
  assert.equal(sanitizeExportName("  ../../rahasia  ", "x"), "rahasia");
  assert.equal(sanitizeExportName("a\u0000b\u001fc", "x"), "a b c");
  assert.equal(sanitizeExportName("  banyak   spasi  ", "x"), "banyak spasi");
});

test("nama kosong, tidak valid, atau nama perangkat dipakai fallback", () => {
  assert.equal(sanitizeExportName("", "fallback"), "fallback");
  assert.equal(sanitizeExportName("   ", "fallback"), "fallback");
  assert.equal(sanitizeExportName(".xlsx", "fallback"), "fallback");
  assert.equal(sanitizeExportName("..", "fallback"), "fallback");
  assert.equal(sanitizeExportName("CON", "fallback"), "fallback");
  assert.equal(sanitizeExportName(undefined, "fallback"), "fallback");
});

test("nama dipotong 100 karakter dan karakter Unicode tetap utuh", () => {
  const long = "Laporan ".repeat(30);
  assert.ok([...sanitizeExportName(long, "x")].length <= 100);
  assert.equal(sanitizeExportName("Ujian Matematika Ñandú", "x"), "Ujian Matematika Ñandú");
  assert.equal(xlsxFileName("Rekap"), "Rekap.xlsx");
});

test("Content-Disposition memuat nama ASCII dan nama UTF-8", () => {
  assert.equal(
    contentDisposition("Rekap Ñandú.xlsx"),
    "attachment; filename=\"Rekap _and_.xlsx\"; filename*=UTF-8''Rekap%20%C3%91and%C3%BA.xlsx",
  );
  const header = contentDisposition('nama"jahat\\.xlsx');
  assert.ok(!header.includes('filename="nama"'));
  assert.match(header, /^attachment; filename="nama_jahat_\.xlsx"/);
});

test("pratinjau sel mengubah nilai Excel menjadi teks", () => {
  assert.equal(previewCellText(null), "");
  assert.equal(previewCellText("Budi"), "Budi");
  assert.equal(previewCellText(12), "12");
  assert.equal(previewCellText(8.333), "8.33");
  assert.equal(previewCellText({ score: 75 }), "75");
  assert.equal(previewCellText({ score: 66.67 }), "66.67");
  assert.equal(previewCellText({ text: "Periksa", style: "conflict" }), "Periksa");
  assert.equal(previewCellText(Number.NaN), "");
});

test("pratinjau membatasi baris per sheet dan mencatat jumlah total", () => {
  const sheets = [{ name: "Rekap", columns: [{ title: "No" }, { title: "Nama" }], rows: Array.from({ length: 25 }, (_, i) => [i + 1, `Siswa ${i + 1}`]) }];
  const [preview] = previewSheets(sheets);
  assert.equal(preview.name, "Rekap");
  assert.deepEqual(preview.columns, ["No", "Nama"]);
  assert.equal(preview.rows.length, 10);
  assert.deepEqual(preview.rows[0], ["1", "Siswa 1"]);
  assert.equal(preview.totalRows, 25);
});
