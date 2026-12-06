import type { IdentityListPageData } from "@/lib/participant-identity-types";
import type { PasswordPageData } from "@/lib/participant-password-types";

// Versi ini hanya untuk menolak dialog usang, bukan rahasia/autentikasi.
export type LoginLock = {
  identityId: string;
  studentId: string;
  username: string;
  identityRevision: string;
  studentRevision: string;
  periodRevision: string;
  lockedUntil: string;
};

export type AccountPageData = {
  identities: IdentityListPageData;
  passwords: PasswordPageData;
  locks: LoginLock[];
  withPassword: number;
};

export type UnlockActionResult = { ok: true; message: string } | { ok: false; error: string };
