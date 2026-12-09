"use server";

import { participantView } from "@/lib/participant-auth";
import { TOKEN_LOCK_REASON } from "@/lib/participant-lock-format.mjs";

// Dipanggil klien saat notifikasi kunci token tersimpan dipulihkan. Hanya kunci akun yang dapat
// dibuka pengawas, jadi batas global sistem tidak diperiksa ulang (null = pakai data tersimpan).
export async function checkParticipantTokenLock(context: unknown): Promise<number | null> {
  if (!context || typeof context !== "object" || (context as { reason?: unknown }).reason !== TOKEN_LOCK_REASON) return null;
  const view = await participantView(1);
  return view ? view.tokenLockSeconds ?? 0 : null;
}
