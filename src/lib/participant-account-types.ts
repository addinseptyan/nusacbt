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

// Kunci token ujian per identitas (lima token salah, 15 menit). Berbeda dari kunci login.
export type TokenLock = { identityId: string; lockedUntil: string };

// Status kontrol akun untuk baris yang tampil. identityRevision dipakai untuk menolak perubahan usang.
export type AccountControl = {
  identityId: string;
  identityRevision: string;
  loginEnabled: boolean;
  suspensionReason: string | null;
  loggedInToday: boolean;
  lastLoginAt: string | null;
  hasSession: boolean;
};

export type AccountPageData = {
  identities: IdentityListPageData;
  passwords: PasswordPageData;
  locks: LoginLock[];
  tokenLocks: TokenLock[];
  controls: AccountControl[];
  monitor: { loggedInToday: number; loginDisabled: number };
  withPassword: number;
};

export type UnlockActionResult = { ok: true; message: string } | { ok: false; error: string };
