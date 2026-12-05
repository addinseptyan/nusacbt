import { expect, test } from "@playwright/test";

import { loginAsAdmin } from "./helpers";
import { cleanupTopics, createQuestion, createTopic, suffix, testDatabase } from "./question-helpers";

// Soal yang dipakai tes ujian tidak boleh terhapus oleh penghapusan banyak.
async function usedInExamTest(client: ReturnType<typeof testDatabase>, topicId: string, prompt: string, cleanup: { periods: string[]; tests: string[] }) {
  const question = await createQuestion(client, topicId, prompt);
  const period = (await client.query<{ id: string }>("INSERT INTO exam_periods(name,start_date) VALUES($1,'2026-01-01') RETURNING id::text AS id", [`Batch ${prompt}`])).rows[0].id;
  cleanup.periods.push(period);
  const examTest = (await client.query<{ id: string }>(
    "INSERT INTO exam_tests(period_id,name,starts_at,time_zone,duration_minutes) VALUES($1,$2,'2026-11-17T01:30Z','WIB',90) RETURNING id::text AS id", [period, `Tes ${prompt}`],
  )).rows[0].id;
  cleanup.tests.push(examTest);
  await client.query("INSERT INTO exam_test_questions(exam_test_id,question_id,position) VALUES($1,$2,1)", [examTest, question.id]);
  return question;
}

async function countTopic(client: ReturnType<typeof testDatabase>, topicId: string) {
  return (await client.query<{ n: number }>("SELECT count(*)::int AS n FROM question_bank WHERE topic_id=$1::bigint", [topicId])).rows[0].n;
}

async function cleanupExam(client: ReturnType<typeof testDatabase>, cleanup: { periods: string[]; tests: string[] }) {
  if (cleanup.tests.length) await client.query("DELETE FROM exam_tests WHERE id=ANY($1::bigint[])", [cleanup.tests]);
  if (cleanup.periods.length) await client.query("DELETE FROM exam_periods WHERE id=ANY($1::bigint[])", [cleanup.periods]);
}

test("hapus banyak soal: pilih semua hasil filter lintas halaman dan lewati soal yang dipakai tes", async ({ page }) => {
  test.setTimeout(120_000);
  const tag = suffix();
  const client = testDatabase(); await client.connect();
  const topics: string[] = [];
  const cleanup = { periods: [] as string[], tests: [] as string[] };
  try {
    const topicId = await createTopic(client, `Batch Banyak ${tag}`);
    topics.push(topicId);
    const ids: string[] = [];
    for (let index = 1; index <= 26; index += 1) ids.push((await createQuestion(client, topicId, `Soal banyak ${tag} ${index}`)).id);
    const used = await usedInExamTest(client, topicId, `Soal dipakai ${tag}`, cleanup);
    await loginAsAdmin(page);
    await page.goto(`/data-modul/soal?topik=${topicId}`);
    await expect(page.getByRole("heading", { name: /Bank Soal/ })).toBeVisible();
    await expect(page.getByRole("list", { name: "Daftar soal" }).locator("li[data-question-id]")).toHaveCount(25);
    await expect(page.getByText("Halaman 1 dari 2", { exact: false })).toBeVisible();

    await page.getByRole("checkbox", { name: /Pilih semua hasil filter \(27\)/ }).check();
    await expect(page.getByText("27 soal dipilih", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Hapus yang dipilih (27)", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Hapus 27 soal terpilih?", exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Ya, hapus soal terpilih", exact: true }).click();
    await expect(page.getByText("26 soal berhasil dihapus.", { exact: false })).toBeVisible();
    await expect(page.getByText("1 soal dilewati karena masih dipakai", { exact: false })).toBeVisible();
    await expect(dialog).toBeHidden();

    expect(await countTopic(client, topicId)).toBe(1);
    expect((await client.query("SELECT id FROM question_bank WHERE id=$1::bigint", [used.id])).rowCount).toBe(1);
    expect((await client.query("SELECT id FROM question_bank WHERE id=ANY($1::bigint[])", [ids])).rowCount).toBe(0);
  } finally {
    await cleanupExam(client, cleanup);
    await cleanupTopics(client, topics);
    await client.end();
  }
});

test("pilih per soal dapat dibatalkan, lalu hapus beberapa soal terpilih saja", async ({ page }) => {
  test.setTimeout(90_000);
  const tag = suffix();
  const client = testDatabase(); await client.connect();
  const topics: string[] = [];
  try {
    const topicId = await createTopic(client, `Batch Pilih ${tag}`);
    topics.push(topicId);
    const ids: string[] = [];
    for (let index = 1; index <= 3; index += 1) ids.push((await createQuestion(client, topicId, `Soal pilih ${tag} ${index}`)).id);
    await loginAsAdmin(page);
    await page.goto(`/data-modul/soal?topik=${topicId}`);
    await expect(page.locator(`li[data-question-id="${ids[0]}"]`)).toBeVisible();

    await page.getByRole("checkbox", { name: `Pilih soal ${ids[0]}`, exact: true }).check();
    await page.getByRole("checkbox", { name: `Pilih soal ${ids[1]}`, exact: true }).check();
    await expect(page.getByText("2 soal dipilih", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Batal pilih", exact: true }).click();
    await expect(page.getByText("soal dipilih", { exact: false })).toHaveCount(0);

    await page.getByRole("checkbox", { name: `Pilih soal ${ids[0]}`, exact: true }).check();
    await page.getByRole("checkbox", { name: `Pilih soal ${ids[2]}`, exact: true }).check();
    await page.getByRole("button", { name: "Hapus yang dipilih (2)", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Hapus 2 soal terpilih?", exact: true });
    await dialog.getByRole("button", { name: "Ya, hapus soal terpilih", exact: true }).click();
    await expect(page.getByText("2 soal berhasil dihapus.", { exact: false })).toBeVisible();

    expect((await client.query("SELECT id FROM question_bank WHERE id=$1::bigint", [ids[1]])).rowCount).toBe(1);
    expect(await countTopic(client, topicId)).toBe(1);
  } finally {
    await cleanupTopics(client, topics);
    await client.end();
  }
});

test("hapus semua soal satu mapel memerlukan nama mapel dan tidak menyentuh mapel lain", async ({ page }) => {
  test.setTimeout(120_000);
  const tag = suffix();
  const client = testDatabase(); await client.connect();
  const topics: string[] = [];
  const cleanup = { periods: [] as string[], tests: [] as string[] };
  try {
    const target = `Batch Semua ${tag}`;
    const targetId = await createTopic(client, target);
    topics.push(targetId);
    const otherId = await createTopic(client, `Batch Lain ${tag}`);
    topics.push(otherId);
    for (let index = 1; index <= 2; index += 1) await createQuestion(client, targetId, `Soal semua ${tag} ${index}`);
    await usedInExamTest(client, targetId, `Soal semua dipakai ${tag}`, cleanup);
    for (let index = 1; index <= 2; index += 1) await createQuestion(client, otherId, `Soal lain ${tag} ${index}`);
    await loginAsAdmin(page);
    await page.goto(`/data-modul/soal?topik=${targetId}`);
    await expect(page.getByRole("heading", { name: /Bank Soal/ })).toBeVisible();

    await page.getByRole("button", { name: "Hapus semua soal", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Hapus semua soal mata pelajaran?", exact: true });
    await expect(dialog).toBeVisible();
    const confirm = dialog.getByRole("button", { name: "Hapus semua soal", exact: true });
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(`Ketik “${target}” untuk konfirmasi`, { exact: true }).fill(`${target} salah`);
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(`Ketik “${target}” untuk konfirmasi`, { exact: true }).fill(target);
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(page.getByText("2 soal berhasil dihapus.", { exact: false })).toBeVisible();
    await expect(page.getByText("1 soal dilewati karena masih dipakai", { exact: false })).toBeVisible();

    expect(await countTopic(client, targetId)).toBe(1);
    expect(await countTopic(client, otherId)).toBe(2);
  } finally {
    await cleanupExam(client, cleanup);
    await cleanupTopics(client, topics);
    await client.end();
  }
});

test("mode Dev melepas soal terpakai dari tes; tes tetap ada dan checkbox tidak muncul di Mode Production", async ({ page }) => {
  test.setTimeout(120_000);
  const tag = suffix();
  const client = testDatabase(); await client.connect();
  const topics: string[] = [];
  const cleanup = { periods: [] as string[], tests: [] as string[] };
  const prevMode = (await client.query<{ app_mode: string }>("SELECT app_mode FROM app_settings WHERE id = 1")).rows[0].app_mode;
  try {
    const topicId = await createTopic(client, `Batch Dev ${tag}`);
    topics.push(topicId);
    await createQuestion(client, topicId, `Soal dev biasa ${tag}`);
    const used = await usedInExamTest(client, topicId, `Soal dev dipakai ${tag}`, cleanup);
    const examTestId = cleanup.tests[0];

    await client.query("UPDATE app_settings SET app_mode = 'production', revision = revision + 1 WHERE id = 1");
    await loginAsAdmin(page);
    await page.goto(`/data-modul/soal?topik=${topicId}`);
    await expect(page.getByRole("heading", { name: /Bank Soal/ })).toBeVisible();
    await page.getByRole("checkbox", { name: /Pilih semua hasil filter \(2\)/ }).check();
    await page.getByRole("button", { name: "Hapus yang dipilih (2)", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Hapus 2 soal terpilih?", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Batal", exact: true }).click();
    await expect(dialog).toBeHidden();

    await client.query("UPDATE app_settings SET app_mode = 'dev', revision = revision + 1 WHERE id = 1");
    await page.reload();
    await page.getByRole("checkbox", { name: /Pilih semua hasil filter \(2\)/ }).check();
    await page.getByRole("button", { name: "Hapus yang dipilih (2)", exact: true }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("checkbox", { name: /Mode Dev: lepaskan juga/ }).check();
    await dialog.getByRole("button", { name: "Ya, hapus soal terpilih", exact: true }).click();
    await expect(page.getByText("2 soal berhasil dihapus.", { exact: false })).toBeVisible();
    await expect(page.getByText("1 di antaranya masih dipakai; 1 relasi tes dan 0 relasi jadwal dilepas.", { exact: false })).toBeVisible();
    await expect(dialog).toBeHidden();

    expect(await countTopic(client, topicId)).toBe(0);
    expect((await client.query("SELECT id FROM exam_tests WHERE id=$1::bigint", [examTestId])).rowCount).toBe(1);
    expect((await client.query("SELECT 1 FROM exam_test_questions WHERE question_id=$1::bigint", [used.id])).rowCount).toBe(0);
  } finally {
    await client.query("UPDATE app_settings SET app_mode = $1, revision = revision + 1 WHERE id = 1", [prevMode]);
    await cleanupExam(client, cleanup);
    await cleanupTopics(client, topics);
    await client.end();
  }
});
