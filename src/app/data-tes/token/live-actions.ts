"use server";

import type { PoolClient } from "pg";

import { displayToken, TOKEN_COLUMNS, TOKEN_JOINS, type TokenRow } from "@/app/data-tes/token/token-data";
import type { Zone } from "@/app/data-tes/token/token-display";
import { withCodeIfActive } from "@/app/data-tes/token/token-status";
import { lockActiveAdminSession, PERMISSION_DENIED_MESSAGE, requireAdminAccess } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { loadDefaultTimeZoneWithClient } from "@/lib/app-settings-service";
import { ExamTokenKeyProblem, readConfiguredTokenKey, tokenKeyStatus } from "@/lib/exam-token-key";
import type { AccessTokenRecord, TokenKeyStatus } from "@/lib/exam-token-types";
import { ensureGlobalTokenAutoRotated, readGlobalAutoRotateWithClient } from "@/lib/global-token-scheduler";
import { getPostgresPool } from "@/lib/postgres";

export type LiveTokenSlot = { kind: "global" } | { kind: "token"; id: string };
export type LiveTokenView = {
  token: AccessTokenRecord | null;
  serverNow: string;
  keyStatus: TokenKeyStatus;
  autoRotate: boolean;
  defaultTimeZone: Zone;
};
export type LiveTokenViewResult = { ok: true; view: LiveTokenView } | { ok: false; error: string };

class SessionExpired extends Error {}

/**
 * Dipanggil modal layar penuh secara berkala. Slot global selalu membaca token global
 * terbaru yang belum dicabut, dan rotasi otomatis dijalankan di sini, sehingga modal
 * pindah ke kode baru tanpa perlu memuat ulang halaman. Kode hanya dikirim untuk token
 * yang masih berlaku pada waktu server.
 */
export async function loadLiveTokenView(slot: LiveTokenSlot): Promise<LiveTokenViewResult> {
  const { allowed } = await requireAdminAccess("tokens.manage");
  if (!allowed) return { ok: false, error: PERMISSION_DENIED_MESSAGE };
  if (slot.kind === "token" && !/^[1-9][0-9]{0,18}$/.test(slot.id)) return { ok: false, error: "Token tidak valid." };

  await ensureGlobalTokenAutoRotated().catch(() => false);
  let key: Buffer | undefined;
  let keyStatus: TokenKeyStatus = "missing";
  try { key = await readConfiguredTokenKey(); }
  catch (error) { keyStatus = error instanceof ExamTokenKeyProblem ? error.status : "invalid"; }

  let client: PoolClient | undefined;
  try {
    client = await getPostgresPool().connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    const admin = await lockActiveAdminSession(client);
    if (!admin) throw new SessionExpired();
    if (!adminHasPermission(admin, "tokens.manage")) {
      await client.query("ROLLBACK").catch(() => {});
      return { ok: false, error: PERMISSION_DENIED_MESSAGE };
    }
    if (key) keyStatus = await tokenKeyStatus(client, key);
    const autoRotate = await readGlobalAutoRotateWithClient(client);
    const defaultTimeZone = await loadDefaultTimeZoneWithClient(client);
    const clock = await client.query<{ now: Date }>("SELECT clock_timestamp() AS now");
    const now = clock.rows[0].now;
    const row = slot.kind === "global"
      ? await client.query<TokenRow>(
          `SELECT ${TOKEN_COLUMNS} ${TOKEN_JOINS}
           WHERE k.scope = 'global' AND k.exam_test_id IS NULL AND k.revoked_at IS NULL
           ORDER BY k.issued_at DESC, k.id DESC LIMIT 1`,
        )
      : await client.query<TokenRow>(`SELECT ${TOKEN_COLUMNS} ${TOKEN_JOINS} WHERE k.id = $1::bigint`, [slot.id]);
    const token = row.rows[0] ? withCodeIfActive(displayToken(row.rows[0], key, keyStatus), now.getTime()) : null;
    const active = await lockActiveAdminSession(client);
    if (!active || active.id !== admin.id) throw new SessionExpired();
    await client.query("COMMIT");
    return {
      ok: true,
      view: { token, serverNow: now.toISOString(), keyStatus, autoRotate: autoRotate.enabled, defaultTimeZone },
    };
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    if (error instanceof SessionExpired) return { ok: false, error: "Sesi admin berakhir. Muat ulang halaman dan masuk kembali." };
    return { ok: false, error: "Status token belum dapat dimuat. Mencoba lagi..." };
  } finally {
    key?.fill(0);
    client?.release();
  }
}
