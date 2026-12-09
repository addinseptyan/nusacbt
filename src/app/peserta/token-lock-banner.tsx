"use client";

import { LockNotice, TOKEN_LOCK_STORAGE_KEY, useLockCountdown } from "@/components/participant-lock-notice";
import { checkParticipantTokenLock } from "@/app/peserta/token-lock-actions";
import { TOKEN_LOCK_REASON } from "@/lib/participant-lock-format.mjs";

const TOKEN_LOCK_CONTEXT = { reason: TOKEN_LOCK_REASON };

/**
 * Banner di daftar jadwal: sisa kunci dari server, dan tetap terlihat selama masa kunci
 * (termasuk setelah muat ulang atau kunci yang baru terjadi di tab ini).
 */
export function TokenLockBanner({ seconds }: { seconds: number | null }) {
  const lock = useLockCountdown(seconds, TOKEN_LOCK_REASON, TOKEN_LOCK_STORAGE_KEY, undefined, { context: TOKEN_LOCK_CONTEXT, verify: checkParticipantTokenLock });
  // Tanpa kunci, tidak ada ruang kosong tambahan di tata letak (posisi scroll tetap).
  if (lock.remaining <= 0) return null;
  return (
    <div className="mx-auto max-w-6xl px-4 pt-4 sm:px-6">
      <LockNotice remaining={lock.remaining} reason={lock.reason} title="Token sementara terkunci" hint="Tombol mulai tes aktif kembali setelah waktu habis. Hubungi pengawas jika tes harus segera dimulai." />
    </div>
  );
}
