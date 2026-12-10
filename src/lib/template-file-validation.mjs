import { createHash } from "node:crypto";
import { unzipSync } from "fflate";

export const MAX_TEMPLATE_BYTES = 5 * 1024 * 1024;
export const TEMPLATE_KINDS = Object.freeze({
  soal: Object.freeze({
    label: "Template soal (Word)",
    extension: ".docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    requiredEntry: "word/document.xml",
    requiredMarker: "<w:document",
    fallbackFile: "template-soal-nusacbt.docx",
  }),
  peserta: Object.freeze({
    label: "Template peserta (Excel)",
    extension: ".xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    requiredEntry: "xl/workbook.xml",
    requiredMarker: "<workbook",
    fallbackFile: "template-peserta-nusacbt.xlsx",
  }),
});

export function isTemplateKind(value) {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(TEMPLATE_KINDS, value);
}

// Nama file dibersihkan dari path dan karakter kontrol. Ekstensi harus sesuai jenis.
export function sanitizeTemplateFileName(rawName, kind) {
  const spec = TEMPLATE_KINDS[kind];
  if (!spec || typeof rawName !== "string") return null;
  const base = rawName.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f"<>:|?*]/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned.toLowerCase().endsWith(spec.extension)) return null;
  const stem = cleaned.slice(0, -spec.extension.length).trim().slice(0, 160);
  if (!stem) return null;
  return `${stem}${spec.extension}`;
}

export function templateContentDisposition(fileName) {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

// Memeriksa jenis, ukuran, sinyal ZIP, dan isi entri utama (word/document.xml
// atau xl/workbook.xml). Hanya entri itu yang didekompresi.
export function validateTemplateUpload({ kind, fileName, bytes }) {
  if (!isTemplateKind(kind)) return { ok: false, error: "Jenis template tidak dikenal." };
  const spec = TEMPLATE_KINDS[kind];
  const name = sanitizeTemplateFileName(fileName, kind);
  if (!name) return { ok: false, error: `Pilih file ${spec.extension} untuk ${spec.label.toLowerCase()}.` };
  const data = bytes instanceof Uint8Array ? bytes : null;
  if (!data || data.byteLength === 0) return { ok: false, error: "File kosong." };
  if (data.byteLength > MAX_TEMPLATE_BYTES) return { ok: false, error: "Ukuran file maksimal 5 MB." };
  if (!(data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04)) {
    return { ok: false, error: `File bukan dokumen ${spec.extension.slice(1).toUpperCase()} yang valid.` };
  }
  let entries;
  try {
    entries = unzipSync(data, { filter: (file) => file.name === spec.requiredEntry });
  } catch {
    return { ok: false, error: `File bukan dokumen ${spec.extension.slice(1).toUpperCase()} yang valid.` };
  }
  const entry = entries[spec.requiredEntry];
  if (!entry || !Buffer.from(entry).toString("utf8").includes(spec.requiredMarker)) {
    return { ok: false, error: `Isi file tidak sesuai ${spec.label.toLowerCase()}.` };
  }
  return {
    ok: true,
    fileName: name,
    mime: spec.mime,
    sizeBytes: data.byteLength,
    sha256: createHash("sha256").update(data).digest("hex"),
  };
}
