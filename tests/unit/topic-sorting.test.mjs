import assert from "node:assert/strict";
import test from "node:test";

import { sortTopicsByQuestionCount } from "../../src/lib/topic-sorting.mjs";

test("urutkan mata pelajaran berdasarkan jumlah soal tanpa mengubah urutan sumber", () => {
  const topics = [
    { id: "a", name: "Alpha", questionCount: 2 },
    { id: "b", name: "Beta", questionCount: 0 },
    { id: "c", name: "Gamma", questionCount: 5 },
    { id: "d", name: "Delta", questionCount: 2 },
    { id: "e", name: "Epsilon" },
  ];

  assert.deepEqual(
    sortTopicsByQuestionCount(topics, "desc").map((topic) => topic.id),
    ["c", "a", "d", "b", "e"],
  );
  assert.deepEqual(
    sortTopicsByQuestionCount(topics, "asc").map((topic) => topic.id),
    ["b", "e", "a", "d", "c"],
  );
  assert.deepEqual(topics.map((topic) => topic.id), ["a", "b", "c", "d", "e"]);
});

test("arah pengurutan yang tidak didukung ditolak", () => {
  assert.throws(() => sortTopicsByQuestionCount([], "sideways"), /arah pengurutan/i);
});
