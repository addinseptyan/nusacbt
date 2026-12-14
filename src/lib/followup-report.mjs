import { calculateFinalGrade } from "./exam-final-grade.mjs";

// Rekap susulan & remidi per periode. Modul ini murni (tanpa database) agar
// aturan klasifikasi, filter, dan pencarian sama di server dan di layar.
//
// Susulan : belum punya pengerjaan reguler selesai, dan belum punya susulan
//           atau remidi selesai.
// Remidi  : belum punya susulan/remidi selesai, nilai akhir sudah ditetapkan,
//           dan nilai akhir di bawah KKM.
// Belum   : belum punya susulan/remidi selesai, nilai di bawah KKM, tetapi nilai
//           akhir belum ditetapkan. Dihitung terpisah dan tidak masuk daftar remidi.
//
// KKM diisi manual pada setiap tampilan dan tidak disimpan.

export const FOLLOW_UP_MAX_ROWS = 5000;
export const FILTER_FIELDS = ["name", "class", "test"];
export const FILTER_PARAM = { name: "siswa", class: "kelas", test: "tes" };
export const FILTER_LABEL = { name: "Nama", class: "Kelas", test: "Tes" };
const MAX_FILTER_VALUES = 50;
const MAX_VALUE_LENGTH = 200;

function toItem(row) {
  return {
    key: `${row.testId}:${row.studentId}`,
    testId: row.testId,
    testName: row.testName,
    studentId: row.studentId,
    name: row.name,
    nisn: row.nisn,
    className: row.className,
  };
}

/**
 * @param {Array<{testId:string,testName:string,studentId:string,name:string,nisn:string,className:string,
 *   method:"highest"|"average",finishedRegular:boolean,hasFollowUp:boolean,finalized:boolean,
 *   attempts:Array<{correctCount:number,questionCount:number}>}>} rows
 * @param {number|null} kkm null berarti KKM belum diisi.
 */
export function buildFollowUpReport(rows, kkm) {
  const susulan = [];
  for (const row of rows) {
    if (!row.finishedRegular && !row.hasFollowUp) susulan.push(toItem(row));
  }
  if (kkm === null) return { susulan, remidi: [], belum: null };
  const remidi = [];
  let belum = 0;
  for (const row of rows) {
    if (row.hasFollowUp) continue;
    const score = calculateFinalGrade(row.method, row.attempts);
    if (score === null || score >= kkm) continue;
    if (row.finalized) remidi.push({ ...toItem(row), score });
    else belum += 1;
  }
  return { susulan, remidi, belum };
}

export function parseKkm(raw) {
  const text = String(raw ?? "").trim().replace(",", ".");
  if (text === "") return { ok: true, value: null };
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text) || Number(text) > 100) {
    return { ok: false, error: "KKM harus berupa angka 0–100 dengan paling banyak dua desimal." };
  }
  return { ok: true, value: Number(text) };
}

export function fieldValue(row, field) {
  if (field === "name") return row.name;
  if (field === "class") return row.className;
  return row.testName;
}

export function toggleFilter(filters, field, value) {
  const exists = filters.some((f) => f.field === field && f.value === value);
  return exists
    ? filters.filter((f) => !(f.field === field && f.value === value))
    : [...filters, { field, value }];
}

export function removeFilter(filters, target) {
  return filters.filter((f) => !(f.field === target.field && f.value === target.value));
}

/** Nilai dalam satu kolom digabung dengan ATAU; antar kolom dengan DAN. */
export function applyFilters(rows, filters) {
  if (!filters.length) return rows;
  const fields = Array.from(new Set(filters.map((f) => f.field)));
  return rows.filter((row) =>
    fields.every((field) => filters.filter((f) => f.field === field).some((f) => f.value === fieldValue(row, field))),
  );
}

function rowText(row) {
  const score = row.score === undefined ? "" : formatScore(row.score);
  return [row.name, row.nisn, row.className, row.testName, score].join(" ").toLowerCase();
}

/** Setiap kata dalam kueri harus ada di salah satu kolom baris (tidak peka huruf besar/kecil). */
export function applySearch(rows, query) {
  const terms = String(query ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return rows;
  return rows.filter((row) => {
    const text = rowText(row);
    return terms.every((term) => text.includes(term));
  });
}

export function formatScore(value) {
  return value.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Parameter URL: siswa, kelas, tes (berulang), dan cari. Dipakai pratinjau dan unduhan. */
export function filtersToParams(filters, query) {
  const params = new URLSearchParams();
  for (const f of filters) params.append(FILTER_PARAM[f.field], f.value);
  const q = String(query ?? "").trim();
  if (q) params.set("cari", q);
  return params;
}

export function parseFilterParams(searchParams) {
  const filters = [];
  for (const field of FILTER_FIELDS) {
    const values = searchParams.getAll(FILTER_PARAM[field]).slice(0, MAX_FILTER_VALUES);
    for (const raw of values) {
      const value = String(raw).slice(0, MAX_VALUE_LENGTH);
      if (value && !filters.some((f) => f.field === field && f.value === value)) filters.push({ field, value });
    }
  }
  const query = String(searchParams.get("cari") ?? "").slice(0, MAX_VALUE_LENGTH);
  return { filters, query };
}

/** Rumus yang sama dengan layar: rekap yang tampil (setelah filter dan pencarian). */
export function visibleRows(rows, filters, query) {
  return applySearch(applyFilters(rows, filters), query);
}
