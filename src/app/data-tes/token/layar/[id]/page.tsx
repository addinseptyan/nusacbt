import { notFound, redirect } from "next/navigation";
import type { PoolClient } from "pg";

import type { Zone } from "@/app/data-tes/token/token-display";
import { tokenStatus } from "@/app/data-tes/token/token-status";
import { displayToken, TOKEN_COLUMNS, TOKEN_JOINS, type TokenRow } from "@/app/data-tes/token/token-data";
import { TokenFullscreen } from "@/app/data-tes/token/layar/[id]/token-fullscreen";
import { AccessDenied } from "@/components/access-denied";
import { lockActiveAdminSession, requireAdminAccess } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { loadDefaultTimeZoneWithClient } from "@/lib/app-settings-service";
import { ExamTokenKeyProblem, readConfiguredTokenKey, tokenKeyStatus } from "@/lib/exam-token-key";
import type { AccessTokenRecord, TokenKeyStatus } from "@/lib/exam-token-types";
import { getPostgresPool } from "@/lib/postgres";

export const metadata = { title: "Token layar penuh" };
export const dynamic = "force-dynamic";

class SessionExpired extends Error {}
class TokenPermissionDenied extends Error {}

export default async function TokenFullscreenPage({ params }: { params: Promise<{ id: string }> }) {
  const { allowed } = await requireAdminAccess("tokens.manage");
  if (!allowed) return <AccessDenied section="Data tes" title="Token" />;
  const { id } = await params;
  if (!/^[1-9][0-9]{0,18}$/.test(id)) notFound();

  let client: PoolClient | undefined; let key: Buffer | undefined;
  let token: AccessTokenRecord | null = null; let serverNow = ""; let keyStatus: TokenKeyStatus = "missing";
  let defaultTimeZone: Zone = "WIB";
  try {
    try { key = await readConfiguredTokenKey(); }
    catch (error) { keyStatus = error instanceof ExamTokenKeyProblem ? error.status : "invalid"; }
    client = await getPostgresPool().connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    const admin = await lockActiveAdminSession(client);
    if (!admin) throw new SessionExpired();
    if (!adminHasPermission(admin, "tokens.manage")) throw new TokenPermissionDenied();
    defaultTimeZone = await loadDefaultTimeZoneWithClient(client);
    if (key) keyStatus = await tokenKeyStatus(client, key);
    const clock = await client.query<{ now: Date }>("SELECT clock_timestamp() AS now");
    const row = await client.query<TokenRow>(
      `SELECT ${TOKEN_COLUMNS} ${TOKEN_JOINS} WHERE k.id = $1::bigint`, [id],
    );
    serverNow = clock.rows[0].now.toISOString();
    if (row.rows[0]) {
      const record = displayToken(row.rows[0], key, keyStatus);
      // Kode tidak dikirim ke browser kecuali token masih berlaku pada waktu server.
      token = tokenStatus(record, clock.rows[0].now.getTime()) === "Aktif" ? record : { ...record, code: null };
    }
    const active = await lockActiveAdminSession(client);
    if (!active || active.id !== admin.id) throw new SessionExpired();
    await client.query("COMMIT");
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    if (error instanceof SessionExpired) redirect("/login");
    if (error instanceof TokenPermissionDenied) return <AccessDenied section="Data tes" title="Token" />;
    throw error;
  } finally { key?.fill(0); client?.release(); }

  if (!token) notFound();
  return <TokenFullscreen token={token} serverNow={serverNow} keyStatus={keyStatus} defaultTimeZone={defaultTimeZone} />;
}
