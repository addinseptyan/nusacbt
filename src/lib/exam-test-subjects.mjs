// Ringkasan mata pelajaran (topik bank soal) untuk satu rancangan tes.
// Dikelompokkan menurut topicId, bukan nama: dua mapel dengan nama sama tetapi tag berbeda
// (mis. AGAMA kelas X dan AGAMA kelas XI) harus tampil sebagai dua mapel terpisah.
// Soal yang tidak ditemukan di bank dilewati.

/**
 * @param {string[]} questionIds
 * @param {Map<string, { topicId: string, name: string, tags?: string[] | null }>} topicByQuestionId
 * @returns {Array<{ topicId: string, name: string, tags: string[], count: number }>}
 */
export function summarizeTestSubjects(questionIds, topicByQuestionId) {
  const counts = new Map();
  for (const id of questionIds) {
    const topic = topicByQuestionId.get(id);
    if (!topic) continue;
    const entry = counts.get(topic.topicId) ?? { topicId: topic.topicId, name: topic.name, tags: topic.tags ?? [], count: 0 };
    entry.count += 1;
    counts.set(topic.topicId, entry);
  }
  return [...counts.values()].sort((a, b) =>
    b.count - a.count
    || a.name.localeCompare(b.name, "id")
    || a.tags.join(", ").localeCompare(b.tags.join(", "), "id"));
}

/**
 * Label mapel lengkap dengan tag, mis. "AGAMA · Kelas X" atau "Matematika" bila tanpa tag.
 * @param {{ name: string, tags?: string[] | null }} subject
 * @returns {string}
 */
export function formatSubjectLabel(subject) {
  return (subject.tags ?? []).length ? `${subject.name} · ${subject.tags.join(", ")}` : subject.name;
}
