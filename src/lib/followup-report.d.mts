export type FollowUpMethod = "highest" | "average";
export type FollowUpField = "name" | "class" | "test";
export type FollowUpFilter = { field: FollowUpField; value: string };

export type FollowUpRow = {
  testId: string;
  testName: string;
  studentId: string;
  name: string;
  nisn: string;
  className: string;
  method: FollowUpMethod;
  finishedRegular: boolean;
  hasFollowUp: boolean;
  finalized: boolean;
  attempts: Array<{ correctCount: number; questionCount: number }>;
};

export type FollowUpItem = {
  key: string;
  testId: string;
  testName: string;
  studentId: string;
  name: string;
  nisn: string;
  className: string;
  score?: number;
};

export type FollowUpReport = {
  susulan: FollowUpItem[];
  remidi: FollowUpItem[];
  belum: number | null;
};

export const FOLLOW_UP_MAX_ROWS: number;
export const FILTER_FIELDS: FollowUpField[];
export const FILTER_PARAM: Record<FollowUpField, string>;
export const FILTER_LABEL: Record<FollowUpField, string>;

export function buildFollowUpReport(rows: FollowUpRow[], kkm: number | null): FollowUpReport;
export function parseKkm(raw: unknown): { ok: true; value: number | null } | { ok: false; error: string };
export function fieldValue(row: FollowUpItem, field: FollowUpField): string;
export function toggleFilter(filters: FollowUpFilter[], field: FollowUpField, value: string): FollowUpFilter[];
export function removeFilter(filters: FollowUpFilter[], target: FollowUpFilter): FollowUpFilter[];
export function applyFilters<T extends FollowUpItem>(rows: T[], filters: FollowUpFilter[]): T[];
export function applySearch<T extends FollowUpItem>(rows: T[], query: string): T[];
export function formatScore(value: number): string;
export function filtersToParams(filters: FollowUpFilter[], query: string): URLSearchParams;
export function parseFilterParams(searchParams: URLSearchParams): { filters: FollowUpFilter[]; query: string };
export function visibleRows<T extends FollowUpItem>(rows: T[], filters: FollowUpFilter[], query: string): T[];
