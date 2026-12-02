export type CardSort = 'nama_az' | 'nama_za' | 'kelas_az' | 'kelas_za';
export type CardGroupBy = 'individu' | 'kelas';
export type CardFilters = {
  periodId: string | null;
  classIds: string[];
  student: string | null;
  sort: CardSort;
  groupBy: CardGroupBy;
};
export const CARD_SORTS: readonly CardSort[];
export const CARD_GROUPS: readonly CardGroupBy[];
export function parseCardFilters(params: URLSearchParams):
  | { ok: true; filters: CardFilters; page: number }
  | { ok: false; error: string };
export function cardSearchParams(filters: CardFilters, page?: number, includePeriod?: boolean): URLSearchParams;
export function compareCardEntries(
  a: { studentName: string; classLabel: string; nisn: string },
  b: { studentName: string; classLabel: string; nisn: string },
  sort?: CardSort,
  groupBy?: CardGroupBy,
): number;
