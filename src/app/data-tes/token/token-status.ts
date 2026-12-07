import type { AccessTokenRecord } from "@/lib/exam-token-types";

export type TokenStatus = "Aktif" | "Kedaluwarsa" | "Dicabut" | "Diganti" | "Tes dihapus" | "Jadwal berakhir";

export function tokenStatus(token: AccessTokenRecord, now: number): TokenStatus {
  const expires = Date.parse(token.expiresAt);
  if (token.revokedAt && Date.parse(token.revokedAt) < expires) return token.revokedReason === "replaced" ? "Diganti" : "Dicabut";
  if (token.scope === "test" && !token.testId && !token.revokedAt) return "Tes dihapus";
  if (token.revokedAt || expires <= now) return "Kedaluwarsa";
  // Masa token bisa lebih panjang daripada semua jadwal. Ini hanya status
  // admin; validasi peserta dan batas akhir tetap diperiksa server.
  if (token.scope === "test" && token.testEndsAt && Date.parse(token.testEndsAt) <= now) return "Jadwal berakhir";
  return "Aktif";
}

// Kode hanya boleh dikirim ke browser untuk token yang masih berlaku pada waktu server.
// Token yang dicabut, kedaluwarsa, atau diganti tetap tampil sebagai status, tanpa kode.
export function withCodeIfActive(token: AccessTokenRecord, now: number): AccessTokenRecord {
  return tokenStatus(token, now) === "Aktif" ? token : { ...token, code: null };
}
