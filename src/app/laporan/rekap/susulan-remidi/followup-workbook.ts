import "server-only";

import { createReportWorkbook, type SpreadsheetSheet } from "@/lib/report-xlsx.mjs";
import { FILTER_LABEL, formatScore, type FollowUpFilter, type FollowUpItem } from "@/lib/followup-report.mjs";

export type FollowUpKind = "susulan" | "remidi";

export type FollowUpExportMeta = {
  periodName: string;
  kkm: number | null;
  filters: FollowUpFilter[];
  query: string;
};

const columns = (items: Array<[string, number]>) => items.map(([title, width]) => ({ title, width }));

/**
 * Sheet yang sama dipakai untuk pratinjau dan unduhan. Tidak menyalin jawaban, soal, token, atau sandi.
 */
export function followUpSheets(kind: FollowUpKind, list: FollowUpItem[], meta: FollowUpExportMeta): SpreadsheetSheet[] {
  const isRemidi = kind === "remidi";
  const main: SpreadsheetSheet = {
    name: isRemidi ? "Remidi" : "Susulan",
    columns: columns(isRemidi
      ? [["No", 6], ["Nama", 28], ["NISN", 18], ["Kelas", 14], ["Tes", 34], ["Nilai akhir", 14]]
      : [["No", 6], ["Nama", 28], ["NISN", 18], ["Kelas", 14], ["Tes", 34]]),
    rows: list.map((item, index) => (isRemidi
      ? [index + 1, item.name, item.nisn, item.className, item.testName, item.score === undefined ? "" : { score: item.score }]
      : [index + 1, item.name, item.nisn, item.className, item.testName])),
  };
  const filterText = meta.filters.length
    ? meta.filters.map((f) => `${FILTER_LABEL[f.field]}: ${f.value}`).join("; ")
    : "Tidak ada";
  const info: SpreadsheetSheet = {
    name: "Informasi",
    columns: columns([["Keterangan", 30], ["Isi", 70]]),
    rows: [
      ["Periode", meta.periodName],
      ["Jenis", isRemidi ? "Remidi" : "Susulan"],
      ["KKM", isRemidi ? (meta.kkm === null ? "Belum diisi" : formatScore(meta.kkm)) : "Tidak dipakai"],
      ["Filter tabel", filterText],
      ["Pencarian", meta.query.trim() || "Tidak ada"],
      ["Jumlah baris", list.length],
      ["Susulan", "Belum punya pengerjaan reguler selesai dan belum punya susulan atau remidi selesai."],
      ["Remidi", "Belum punya susulan atau remidi selesai, nilai akhir sudah ditetapkan, dan di bawah KKM. KKM tidak disimpan di sistem."],
      ["Status", "Daftar siswa yang akan mengikuti susulan atau remidi. Bukan hasil pengerjaan."],
      ["Privasi", "Khusus admin. Simpan dan bagikan dengan aman."],
    ],
  };
  return [main, info];
}

export function createFollowUpWorkbook(kind: FollowUpKind, list: FollowUpItem[], meta: FollowUpExportMeta): Uint8Array {
  return createReportWorkbook(followUpSheets(kind, list, meta));
}
