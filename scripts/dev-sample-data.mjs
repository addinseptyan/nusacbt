// Mengisi data contoh mode dev dari terminal:
//   npm run dev:sample-data
// Berjalan hanya jika app_settings.app_mode = 'dev'. Kunci dibaca dari
// NUSACBT_PARTICIPANT_KEY_FILE dan NUSACBT_EXAM_TOKEN_KEY_FILE, sama seperti aplikasi.
import nextEnv from "@next/env";
import pg from "pg";

import { loadDevSeedKeys } from "../src/lib/dev-seed-keys.mjs";
import { seedDevSampleData } from "../src/lib/dev-sample-data.mjs";
import { postgresConfig } from "../src/lib/postgres-config.mjs";

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

const client = new pg.Client(postgresConfig());
let keys;
try {
  await client.connect();
  const admin = await client.query("SELECT id::text AS id, username FROM admin_users WHERE is_active ORDER BY id LIMIT 1");
  if (!admin.rows[0]) {
    throw new Error("Belum ada admin aktif. Buat admin dengan npm run admin:create terlebih dahulu.");
  }
  keys = await loadDevSeedKeys(process.cwd());
  const result = await seedDevSampleData(client, { adminId: admin.rows[0].id, ...keys });
  console.log(`Data contoh dibuat: ${result.participants} peserta, ${result.tests} tes, ${result.attempts} percobaan, ${result.retakes} izin ulang, periode "${result.period}".`);
  console.log("Akun contoh memakai username cth0001 sampai cth0120. Sandi acak; atur ulang lewat 'Reset login' di menu Akun Peserta.");
} catch (error) {
  console.error(`Gagal membuat data contoh: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  keys?.participantKey.fill(0);
  keys?.tokenKey.fill(0);
  await client.end().catch(() => {});
}
