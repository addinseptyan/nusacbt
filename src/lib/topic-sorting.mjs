/**
 * Sort a topic list by its aggregate question count, preserving the incoming
 * order for ties so the page's default alphabetical ordering stays stable.
 * @template {{questionCount?:number}} T
 * @param {readonly T[]} topics
 * @param {"asc"|"desc"} direction
 * @returns {T[]}
 */
export function sortTopicsByQuestionCount(topics, direction = "desc") {
  if (direction !== "asc" && direction !== "desc") throw new TypeError("Arah pengurutan jumlah soal tidak didukung.");
  const multiplier = direction === "asc" ? 1 : -1;
  return topics
    .map((topic, index) => ({ topic, index, count: Number.isSafeInteger(topic.questionCount) && topic.questionCount >= 0 ? topic.questionCount : 0 }))
    .sort((a, b) => (a.count - b.count) * multiplier || a.index - b.index)
    .map(({ topic }) => topic);
}
