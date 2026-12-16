"use server";

import { getAdminSessionSafe, PERMISSION_DENIED_MESSAGE } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { saveAppSettings, type SaveAppSettingsResult } from "@/lib/app-settings-service";
import { checkGitHubLatestRelease, getAppVersionInfo, type CheckUpdateResult } from "@/lib/app-version.mjs";
import { resetOperationalDatabaseForDev, type ExecuteCascadeResult } from "@/lib/dev-cascade-delete-service";
import { loadDevSeedKeys } from "@/lib/dev-seed-keys.mjs";
import { seedDevSampleData } from "@/lib/dev-sample-data.mjs";
import { getPostgresPool } from "@/lib/postgres";

export async function saveAppSettingsAction(formData: FormData): Promise<SaveAppSettingsResult> {
  return saveAppSettings(formData);
}

export async function resetDevDatabaseAction(input: {
  acknowledged: boolean;
  confirmPhrase: string;
}): Promise<ExecuteCascadeResult> {
  return resetOperationalDatabaseForDev(input);
}

export type SeedDevSampleResult =
  | { ok: true; message: string }
  | { ok: false; error: string; sessionExpired?: boolean };

// Hanya Superadmin, sama seperti reset database. Seeder sendiri memeriksa app_mode = 'dev'.
export async function seedDevSampleDataAction(): Promise<SeedDevSampleResult> {
  const admin = await getAdminSessionSafe();
  if (!admin) return { ok: false, error: "Sesi admin telah berakhir. Silakan masuk kembali.", sessionExpired: true };
  if (!admin.isSuperuser) return { ok: false, error: "Data contoh hanya dapat dibuat oleh akun Superadmin." };
  let keys: Awaited<ReturnType<typeof loadDevSeedKeys>> | undefined;
  const client = await getPostgresPool().connect();
  try {
    keys = await loadDevSeedKeys(process.env.NUSACBT_INTERNAL_PROJECT_ROOT ?? process.cwd());
    const result = await seedDevSampleData(client, { adminId: admin.id, ...keys });
    return {
      ok: true,
      message: `Data contoh dibuat: ${result.participants} peserta (username cth0001–cth0120), ${result.tests} tes, ${result.attempts} percobaan, ${result.retakes} izin ulang, dan 1 token aktif.`,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Data contoh gagal dibuat." };
  } finally {
    keys?.participantKey.fill(0);
    keys?.tokenKey.fill(0);
    client.release();
  }
}

export async function checkAppUpdateAction(): Promise<
  (CheckUpdateResult & { sessionExpired?: boolean })
> {
  const admin = await getAdminSessionSafe();
  const info = getAppVersionInfo();
  if (!admin) {
    return {
      ok: false,
      currentVersion: info.version,
      currentTag: info.tag,
      sessionExpired: true,
      error: "Sesi admin telah berakhir. Silakan masuk kembali.",
    };
  }
  if (!adminHasPermission(admin, "app_settings.manage")) {
    return {
      ok: false,
      currentVersion: info.version,
      currentTag: info.tag,
      error: PERMISSION_DENIED_MESSAGE,
    };
  }
  return checkGitHubLatestRelease({ currentVersion: info.version });
}

