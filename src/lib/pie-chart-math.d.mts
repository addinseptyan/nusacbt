export type PieItem = { label: string; value: number; color: string };
export type PieSlice = { label: string; value: number; color: string; percent: number; full: boolean; path: string | null };
export function buildPieSlices(items: readonly PieItem[]): PieSlice[];
