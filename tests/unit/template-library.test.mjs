import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { buildPieSlices } from "../../src/lib/pie-chart-math.mjs";
import { sanitizeTemplateFileName, templateContentDisposition, validateTemplateUpload } from "../../src/lib/template-file-validation.mjs";

const soalBytes = new Uint8Array(await readFile(new URL("../../public/templates/template-soal-nusacbt.docx", import.meta.url)));
const pesertaBytes = new Uint8Array(await readFile(new URL("../../public/templates/template-peserta-nusacbt.xlsx", import.meta.url)));

describe("validasi unggahan template", () => {
  it("menerima template bawaan sesuai jenisnya", () => {
    const soal = validateTemplateUpload({ kind: "soal", fileName: "contoh.docx", bytes: soalBytes });
    assert.equal(soal.ok, true);
    assert.match(soal.sha256, /^[0-9a-f]{64}$/);
    assert.equal(soal.sizeBytes, soalBytes.byteLength);
    const peserta = validateTemplateUpload({ kind: "peserta", fileName: "peserta.xlsx", bytes: pesertaBytes });
    assert.equal(peserta.ok, true);
  });

  it("menolak ekstensi yang tidak sesuai jenis", () => {
    assert.equal(validateTemplateUpload({ kind: "soal", fileName: "soal.xlsx", bytes: soalBytes }).ok, false);
    assert.equal(validateTemplateUpload({ kind: "peserta", fileName: "peserta.docx", bytes: pesertaBytes }).ok, false);
  });

  it("menolak isi yang bukan dokumen jenis yang diminta", () => {
    const soalAsPeserta = validateTemplateUpload({ kind: "peserta", fileName: "peserta.xlsx", bytes: soalBytes });
    assert.equal(soalAsPeserta.ok, false);
    const text = new TextEncoder().encode("bukan file");
    assert.equal(validateTemplateUpload({ kind: "soal", fileName: "x.docx", bytes: text }).ok, false);
    assert.equal(validateTemplateUpload({ kind: "soal", fileName: "x.docx", bytes: new Uint8Array(0) }).ok, false);
  });

  it("menolak jenis yang tidak dikenal dan berkas di atas 5 MB", () => {
    assert.equal(validateTemplateUpload({ kind: "lainnya", fileName: "x.docx", bytes: soalBytes }).ok, false);
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(soalBytes.slice(0, 4));
    assert.equal(validateTemplateUpload({ kind: "soal", fileName: "x.docx", bytes: big }).ok, false);
  });

  it("membersihkan nama file dan menjaga ekstensi", () => {
    assert.equal(sanitizeTemplateFileName("..\\dir\\Soal: <contoh>.DOCX", "soal"), "Soal contoh.docx");
    assert.equal(sanitizeTemplateFileName("soal.pdf", "soal"), null);
    assert.equal(sanitizeTemplateFileName(42, "peserta"), null);
  });

  it("header unduhan memakai nama file aman", () => {
    const header = templateContentDisposition("contoh \"x\".docx");
    assert.doesNotMatch(header, /"x"/);
    assert.match(header, /^attachment;/);
  });
});

describe("matematika pie chart", () => {
  it("menghasilkan persentase yang dibulatkan dan mengabaikan nilai nol", () => {
    const slices = buildPieSlices([
      { label: "Sudah", value: 3, color: "#0f0" },
      { label: "Belum", value: 0, color: "#ccc" },
      { label: "Lainnya", value: 1, color: "#00f" },
    ]);
    assert.deepEqual(slices.map((s) => s.label), ["Sudah", "Lainnya"]);
    assert.deepEqual(slices.map((s) => s.percent), [75, 25]);
    assert.ok(slices.every((s) => s.path?.startsWith("M50 50 L")));
  });

  it("satu irisan penuh digambar sebagai lingkaran", () => {
    const [only] = buildPieSlices([{ label: "Semua", value: 7, color: "#123" }]);
    assert.equal(only.full, true);
    assert.equal(only.percent, 100);
    assert.equal(only.path, null);
  });

  it("tanpa data menghasilkan daftar kosong", () => {
    assert.deepEqual(buildPieSlices([{ label: "A", value: 0, color: "#000" }]), []);
    assert.deepEqual(buildPieSlices([]), []);
  });
});
