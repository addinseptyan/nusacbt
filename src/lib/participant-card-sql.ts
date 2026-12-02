import "server-only";
import type { CardFilters } from "@/lib/participant-card-filter.mjs";

// Daftar menggunakan kelas (satu atau lebih) dan pencarian nama/NISN/username.
// Periode ditetapkan server dari pengaturan login, bukan dipilih oleh pengguna.
export const cardFilterCondition = `p.period_id=$1::bigint AND p.ended_at IS NULL
  AND ($2::bigint[] IS NULL OR p.class_id=ANY($2::bigint[]))
  AND ($3::text IS NULL OR strpos(lower(s.name),lower($3::text))>0 OR strpos(s.nisn,$3::text)>0
    OR strpos(lower(COALESCE(i.username,'')),lower($3::text))>0)`;

export function cardFilterValues(filters: CardFilters) {
  return [filters.periodId, filters.classIds.length ? filters.classIds : null, filters.student];
}

export function cardOrderBy(filters: Pick<CardFilters, "sort" | "groupBy">): string {
  if (filters.groupBy === "kelas") {
    if (filters.sort === "kelas_za") {
      return `lower(c.level || ' ' || m.name) DESC, c.id DESC, lower(s.name) ASC, s.nisn ASC, s.id ASC`;
    }
    if (filters.sort === "nama_za") {
      return `lower(c.level || ' ' || m.name) ASC, c.id ASC, lower(s.name) DESC, s.nisn ASC, s.id ASC`;
    }
    return `lower(c.level || ' ' || m.name) ASC, c.id ASC, lower(s.name) ASC, s.nisn ASC, s.id ASC`;
  }
  switch (filters.sort) {
    case "nama_za":
      return `lower(s.name) DESC, s.nisn ASC, s.id ASC`;
    case "kelas_az":
      return `lower(c.level || ' ' || m.name) ASC, c.id ASC, lower(s.name) ASC, s.nisn ASC, s.id ASC`;
    case "kelas_za":
      return `lower(c.level || ' ' || m.name) DESC, c.id DESC, lower(s.name) ASC, s.nisn ASC, s.id ASC`;
    case "nama_az":
    default:
      return `lower(s.name) ASC, s.nisn ASC, s.id ASC`;
  }
}
