import "server-only";

import type { PoolClient } from "pg";

import { lockActiveAdminSession } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { buildFollowUpReport, type FollowUpReport, type FollowUpRow } from "@/lib/followup-report.mjs";
import { loadFollowUpRows, loadPeriods, loadPeriodTests } from "@/lib/followup-report-query.mjs";
import { getPostgresPool } from "@/lib/postgres";

export class FollowUpSessionExpired extends Error {}
export class FollowUpPermissionDenied extends Error {}
export class FollowUpSizeExceeded extends Error {}

export type FollowUpPeriod = { id: string; name: string; isActive: boolean };
export type FollowUpTest = { id: string; name: string; method: "highest" | "average" };
export type FollowUpData = {
  periods: FollowUpPeriod[];
  period: FollowUpPeriod | null;
  tests: FollowUpTest[];
  report: FollowUpReport;
  rowCount: number;
};

/** Periode dari parameter jika ada; jika kosong atau tidak dikenal, memakai periode aktif lalu periode terbaru. */
function choosePeriod(periods: FollowUpPeriod[], requested: string | null): FollowUpPeriod | null {
  return periods.find((p) => p.id === requested) ?? periods.find((p) => p.isActive) ?? periods[0] ?? null;
}

async function read(client: PoolClient, requestedPeriodId: string | null, kkm: number | null): Promise<FollowUpData> {
  const periods = await loadPeriods(client);
  const period = choosePeriod(periods, requestedPeriodId);
  if (!period) return { periods, period: null, tests: [], report: { susulan: [], remidi: [], belum: null }, rowCount: 0 };
  const tests = await loadPeriodTests(client, period.id);
  const { rows, tooMany } = await loadFollowUpRows(client, period.id);
  if (tooMany) throw new FollowUpSizeExceeded("Terlalu banyak peserta dalam satu periode. Hubungi admin untuk mempersempit data.");
  return { periods, period, tests, report: buildFollowUpReport(rows as FollowUpRow[], kkm), rowCount: rows.length };
}

/**
 * Pembacaan dan pembuatan dokumen berada pada snapshot yang sama.
 * KKM dikirim per permintaan dan tidak disimpan.
 */
export async function withFollowUpSnapshot<T>(
  requestedPeriodId: string | null,
  kkm: number | null,
  render: (data: FollowUpData) => T,
): Promise<T> {
  const client = await getPostgresPool().connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    const admin = await lockActiveAdminSession(client);
    if (!admin) throw new FollowUpSessionExpired();
    if (!adminHasPermission(admin, "reports.view")) throw new FollowUpPermissionDenied();
    const data = await read(client, requestedPeriodId, kkm);
    const result = render(data);
    const active = await lockActiveAdminSession(client);
    if (!active || active.id !== admin.id) throw new FollowUpSessionExpired();
    if (!adminHasPermission(active, "reports.view")) throw new FollowUpPermissionDenied();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
