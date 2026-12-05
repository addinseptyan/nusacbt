// Ringkasan mata pelajaran (topik bank soal) untuk satu rancangan tes.
// Dipakai di daftar tes dan modal pilih soal. Soal yang tidak ditemukan di bank dilewati.

export function summarizeTestSubjects(questionIds, topicNameById) {
  const counts = new Map();
  for (const id of questionIds) {
    const name = topicNameById.get(id);
    if (!name) continue;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "id"));
}
