import { parseFilterParams, parseKkm, visibleRows, type FollowUpFilter, type FollowUpItem } from "@/lib/followup-report.mjs";
import type { FollowUpKind } from "./followup-workbook";
import type { FollowUpData } from "./followup-data";

export type FollowUpRequest = {
  kind: FollowUpKind;
  periodId: string | null;
  kkm: number | null;
  filters: FollowUpFilter[];
  query: string;
};

/** Parameter: jenis, periode, kkm, siswa/kelas/tes (berulang), cari. */
export function parseFollowUpRequest(searchParams: URLSearchParams): { ok: true; value: FollowUpRequest } | { ok: false; error: string } {
  const jenis = searchParams.get("jenis");
  if (jenis !== "susulan" && jenis !== "remidi") return { ok: false, error: "Jenis rekap harus susulan atau remidi." };
  const periodRaw = searchParams.get("periode");
  if (periodRaw !== null && !/^\d{1,18}$/.test(periodRaw)) return { ok: false, error: "Periode tidak valid." };
  const kkm = parseKkm(searchParams.get("kkm") ?? "");
  if (!kkm.ok) return { ok: false, error: kkm.error };
  if (jenis === "remidi" && kkm.value === null) return { ok: false, error: "Isi KKM untuk melihat siswa yang akan remidi." };
  const { filters, query } = parseFilterParams(searchParams);
  return { ok: true, value: { kind: jenis, periodId: periodRaw, kkm: kkm.value, filters, query } };
}

/** Daftar yang tampil di layar: pilih sesuai jenis, lalu terapkan filter dan pencarian. */
export function listForRequest(data: FollowUpData, request: FollowUpRequest): FollowUpItem[] {
  const base = request.kind === "remidi" ? data.report.remidi : data.report.susulan;
  return visibleRows(base, request.filters, request.query);
}
