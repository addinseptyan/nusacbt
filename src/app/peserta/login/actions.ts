"use server";

import { redirect } from "next/navigation";

import { authenticateParticipant, endParticipantSession, participantCookieSecure, participantLoginLockSeconds, setParticipantSessionCookie, type ParticipantLoginResult } from "@/lib/participant-auth";
import { parseOptionalParticipantPeriodId, parseParticipantCredentials } from "@/lib/participant-login-validation.mjs";
import { validateParticipantUsername } from "@/lib/participant-identity-validation.mjs";
import { LOGIN_LOCK_REASON } from "@/lib/participant-lock-format.mjs";

// lockSeconds hanya dikirim saat akun terkunci; sisa waktu dihitung server.
export type ParticipantLoginState = { error: string; lockSeconds?: number; lockContext?: ParticipantLockContext; disabled?: boolean };
// Konteks kunci disimpan di klien agar sisa waktu bisa diperiksa ulang ke server setelah muat ulang.
export type ParticipantLockContext = { periodId: string; username: string };
const AUTH_ERROR = "Username atau kata sandi tidak cocok. Hubungi pengawas jika masih tidak dapat masuk.";
const DISABLED_ERROR = "Akun ini sedang dinonaktifkan oleh pengawas. Hubungi pengawas untuk mengaktifkannya kembali.";

export async function participantLoginAction(_previous: ParticipantLoginState, form: FormData): Promise<ParticipantLoginState> {
  const usernames = form.getAll("username");
  const passwords = form.getAll("password");
  const periods = form.getAll("periodId");
  const legacyPeriods = form.getAll("period");
  if (usernames.length !== 1 || passwords.length !== 1 || periods.length > 1 || legacyPeriods.length > 0) {
    return { error: AUTH_ERROR };
  }
  const credentials = parseParticipantCredentials(usernames[0], passwords[0]);
  const periodId = parseOptionalParticipantPeriodId(periods[0]);
  if (!credentials || periodId === "invalid") return { error: AUTH_ERROR };
  let result: ParticipantLoginResult;
  try {
    // Validasi konfigurasi cookie sebelum mengganti sesi yang sudah ada.
    const secure = participantCookieSecure();
    result = await authenticateParticipant({ ...credentials, periodId });
    if (result.kind === "ok") await setParticipantSessionCookie(result.token, secure);
  } catch {
    return { error: "Login belum dapat diproses. Minta pengelola memeriksa koneksi dan konfigurasi server." };
  }
  if (result.kind === "ok") redirect("/peserta");
  if (result.kind === "locked") {
    return {
      error: `Login dikunci sementara. ${LOGIN_LOCK_REASON}`,
      lockSeconds: result.lockSeconds,
      lockContext: { periodId: result.periodId, username: credentials.username },
    };
  }
  if (result.kind === "disabled") return { error: DISABLED_ERROR, disabled: true };
  return { error: AUTH_ERROR };
}

// Dipanggil klien saat notifikasi kunci tersimpan dipulihkan; hanya membaca sisa waktu.
export async function checkParticipantLoginLock(context: unknown): Promise<number> {
  if (!context || typeof context !== "object") return 0;
  const { periodId, username } = context as Partial<ParticipantLockContext>;
  const checkedPeriod = parseOptionalParticipantPeriodId(periodId);
  const checkedUsername = typeof username === "string" && username.length <= 128 ? validateParticipantUsername(username) : null;
  if (typeof checkedPeriod !== "string" || !checkedUsername?.ok) return 0;
  return participantLoginLockSeconds(checkedPeriod, checkedUsername.value.toLowerCase());
}

export async function participantLogoutAction() {
  let failed = false;
  try { await endParticipantSession(); } catch { failed = true; }
  // Jangan mengklaim keluar bila penghapusan sesi di server gagal. Cookie
  // dipertahankan agar tindakan dapat dicoba lagi setelah database pulih.
  if (failed) redirect("/peserta/login?error=logout");
  redirect("/peserta/login");
}
