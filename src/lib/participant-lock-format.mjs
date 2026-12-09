// Format hitung mundur kunci peserta. Modul murni agar bisa diuji tanpa browser.

/** Sisa detik menjadi m:ss; nilai tidak valid atau negatif menjadi 0:00. */
export function formatCountdown(seconds) {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}

/** Pesan kunci token; alasan selalu disebut agar peserta dan pengawas tahu penyebabnya. */
export const TOKEN_LOCK_REASON = "Lima kali kode token salah berturut-turut.";
export const LOGIN_LOCK_REASON = "Lima kali percobaan masuk gagal untuk akun ini.";
export const GLOBAL_TOKEN_LIMIT_REASON = "Terlalu banyak percobaan token di sistem dalam satu menit.";
