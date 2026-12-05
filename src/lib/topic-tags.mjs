// Logika tag mata pelajaran: rekap pemakaian tag dan penggantian/penghapusan tag
// pada daftar tag satu mata pelajaran. Tag dibandingkan tanpa memperhatikan huruf besar-kecil.

import { validateTagList } from "./topic-validation.mjs";

/**
 * Rekap pemakaian tag di semua mata pelajaran, dikelompokkan tanpa memperhatikan huruf besar-kecil.
 * @param {Array<{ tags?: string[] | null }>} topics
 * @returns {Array<{ tag: string, count: number }>} diurutkan menurut nama tag
 */
export function summarizeTagUsage(topics) {
  const usage = new Map();
  for (const topic of topics) {
    for (const tag of topic.tags ?? []) {
      const key = tag.toLowerCase();
      const entry = usage.get(key) ?? { tag, count: 0 };
      entry.count += 1;
      usage.set(key, entry);
    }
  }
  return [...usage.values()].sort((a, b) => a.tag.localeCompare(b.tag, "id", { sensitivity: "base" }) || a.tag.localeCompare(b.tag));
}

/**
 * Mengganti tag `from` menjadi `to` pada daftar tag satu mata pelajaran.
 * Jika `to` kosong atau null, tag `from` dihapus. Jika `to` sudah ada, keduanya digabung.
 * @param {string[]} tags
 * @param {string} from
 * @param {string | null} to
 * @returns {{ok: true, value: string[], signature: string} | {ok: false, error: string}}
 */
export function replaceTagInList(tags, from, to) {
  const fromKey = from.trim().toLowerCase();
  const kept = (tags ?? []).filter((tag) => tag.toLowerCase() !== fromKey);
  const next = to === null || to === undefined || to.trim() === "" ? kept : [...kept, to];
  return validateTagList(next, "mata pelajaran / topik");
}
