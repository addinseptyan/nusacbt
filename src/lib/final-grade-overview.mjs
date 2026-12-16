// Status penetapan nilai akhir massal per tes (halaman Data Tes → Nilai Akhir).
// Aturan mengikuti pratinjau yang disetujui: hanya tes "Siap" dan "Sebagian" yang bisa ditetapkan.
// Peserta yang sudah ditetapkan tidak dihitung lagi sebagai pending.

export const FINAL_GRADE_STATUS_LABEL = Object.freeze({
  siap: "Siap ditetapkan",
  sebagian: "Sebagian ditetapkan",
  tinjau: "Perlu ditinjau",
  belum: "Ada pengerjaan belum selesai",
  kosong: "Belum ada pengerjaan",
  sudah: "Sudah ditetapkan",
});

const ELIGIBLE = new Set(["siap", "sebagian"]);

/**
 * @param {{ finished: number, unfinished: number, finalized: boolean }[]} people
 *   finished = jumlah pengerjaan selesai, unfinished = jumlah pengerjaan belum selesai.
 */
export function classifyFinalGradeTest(people) {
  const participants = people.length;
  const finalized = people.filter((person) => person.finalized).length;
  const pending = people.filter((person) => !person.finalized);
  const unfinished = pending.filter((person) => person.unfinished > 0).length;
  // Lebih dari satu nilai = lebih dari satu pengerjaan selesai untuk satu peserta di satu tes.
  const multi = pending.filter((person) => person.unfinished === 0 && person.finished > 1).length;
  let status;
  if (participants === 0) status = "kosong";
  else if (finalized === participants) status = "sudah";
  else if (multi > 0) status = "tinjau";
  else if (unfinished > 0) status = "belum";
  else if (finalized > 0) status = "sebagian";
  else status = "siap";
  return { status, label: FINAL_GRADE_STATUS_LABEL[status], detail: describeFinalGradeStatus(status, { participants, finalized, unfinished, multi }), participants, finalized, pending: pending.length, eligible: ELIGIBLE.has(status), unfinished, multi };
}

/** @param {string} status @param {{ participants: number, finalized: number, unfinished: number, multi: number }} counts */
export function describeFinalGradeStatus(status, counts) {
  switch (status) {
    case "kosong": return "Belum ada pengerjaan";
    case "sudah": return "Semua peserta sudah ditetapkan";
    case "tinjau": return `${counts.multi} peserta punya lebih dari satu nilai`;
    case "belum": return `${counts.unfinished} peserta masih punya pengerjaan belum selesai`;
    case "sebagian": return `${counts.finalized} dari ${counts.participants} peserta sudah ditetapkan`;
    default: return "Semua pengerjaan selesai";
  }
}

export function isFinalGradeEligible(status) {
  return ELIGIBLE.has(status);
}
