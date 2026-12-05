import { expect, test, type Page } from "@playwright/test";
import pg from "pg";

import { loginAsAdmin } from "./helpers";
import { cleanupTopics, createQuestion, createTopic, suffix, testDatabase } from "./question-helpers";

async function createPeriod(client: pg.Client, tag: string) {
  return (await client.query<{ id: string }>("INSERT INTO exam_periods(name,start_date,end_date) VALUES($1,'2026-01-01','2026-12-31') RETURNING id::text AS id", [`Periode Mapel ${tag}`])).rows[0].id;
}
async function createDraft(client: pg.Client, periodId: string, name: string, questionIds: string[] = []) {
  const id = (await client.query<{ id: string }>(`INSERT INTO exam_tests(period_id,name,starts_at,time_zone,duration_minutes,shuffle_questions,shuffle_options)
    VALUES($1,$2,'2026-11-17T01:30:00Z','WIB',90,false,false) RETURNING id::text AS id`, [periodId, name])).rows[0].id;
  if (questionIds.length) await client.query("INSERT INTO exam_test_questions(exam_test_id,question_id,position) SELECT $1, q, n::int FROM unnest($2::bigint[]) WITH ORDINALITY AS t(q,n)", [id, questionIds]);
  return id;
}
async function cleanup(client: pg.Client, periodId: string | undefined, topicIds: string[]) {
  if (periodId) await client.query("DELETE FROM exam_tests WHERE period_id=$1", [periodId]);
  await cleanupTopics(client, topicIds);
  if (periodId) await client.query("DELETE FROM exam_periods WHERE id=$1", [periodId]);
}
function row(page: Page, id: string) {
  return page.getByRole("list", { name: "Daftar rancangan tes" }).getByRole("listitem").filter({ has: page.getByRole("button", { name: `Ubah tes ${id}` }) });
}

// Semua tes memakai data fiktif dan testDatabase() menolak DB lain.
test("kartu tes dan modal menampilkan mata pelajaran soal beserta jumlahnya", async ({ page }) => {
  test.setTimeout(90_000);
  const client = testDatabase(); await client.connect(); const tag = suffix(); let periodId: string | undefined; const topics: string[] = [];
  try {
    periodId = await createPeriod(client, tag);
    topics.push(await createTopic(client, `Matematika Mapel ${tag}`), await createTopic(client, `IPA Mapel ${tag}`));
    const m1 = await createQuestion(client, topics[0], `M satu ${tag}`);
    const m2 = await createQuestion(client, topics[0], `M dua ${tag}`);
    const i1 = await createQuestion(client, topics[1], `I satu ${tag}`);
    const mixedId = await createDraft(client, periodId, `Tes Campuran ${tag}`, [m1.id, i1.id, m2.id]);
    const emptyId = await createDraft(client, periodId, `Tes Kosong ${tag}`);

    await loginAsAdmin(page);
    await page.getByRole("button", { name: "Data Tes", exact: true }).click();
    await page.getByRole("link", { name: "Daftar Tes", exact: true }).click();
    await expect(page).toHaveURL(/\/data-tes\/daftar$/);

    const mixedRow = row(page, mixedId);
    const chips = mixedRow.getByLabel(/^Mata pelajaran tes \d+$/);
    await expect(chips).toContainText(`Matematika Mapel ${tag}`);
    await expect(chips).toContainText("· 2 soal");
    await expect(chips).toContainText(`IPA Mapel ${tag}`);
    await expect(chips).toContainText("· 1 soal");

    await expect(row(page, emptyId).getByText("mata pelajaran belum tercatat")).toBeVisible();

    await row(page, mixedId).getByRole("button", { name: `Ubah tes ${mixedId}` }).click();
    const form = page.getByRole("dialog", { name: "Ubah rancangan tes", exact: true });
    await expect(form).toBeVisible();
    await expect(form.getByLabel("Mata pelajaran yang difilter")).toContainText("Semua mata pelajaran");
    const selectedSubjects = form.getByLabel("Mata pelajaran soal terpilih");
    await expect(selectedSubjects).toContainText("Soal terpilih berasal dari:");
    await expect(selectedSubjects).toContainText(`Matematika Mapel ${tag} · 2 soal`);
    await expect(selectedSubjects).toContainText(`IPA Mapel ${tag} · 1 soal`);
    await expect(form.getByRole("list", { name: "Urutan soal terpilih" })).toContainText(`IPA Mapel ${tag}`);
  } finally {
    await cleanup(client, periodId, topics);
    await client.end();
  }
});

test("mapel dengan nama sama tetap terpisah berdasarkan tag di kartu dan modal", async ({ page }) => {
  test.setTimeout(90_000);
  const client = testDatabase(); await client.connect(); const tag = suffix(); let periodId: string | undefined; const topics: string[] = [];
  const nameAgama = `Agama Kelas ${tag}`, tagX = `Kelas X ${tag}`, tagXI = `Kelas XI ${tag}`;
  try {
    periodId = await createPeriod(client, tag);
    const sig = (t: string) => t.toLowerCase();
    topics.push((await client.query<{ id: string }>("INSERT INTO question_topics(name, tags, tags_signature) VALUES($1, $2::text[], $3) RETURNING id::text AS id", [nameAgama, [tagX], sig(tagX)])).rows[0].id);
    topics.push((await client.query<{ id: string }>("INSERT INTO question_topics(name, tags, tags_signature) VALUES($1, $2::text[], $3) RETURNING id::text AS id", [nameAgama, [tagXI], sig(tagXI)])).rows[0].id);
    const a1 = await createQuestion(client, topics[0], `A satu ${tag}`);
    const a2 = await createQuestion(client, topics[0], `A dua ${tag}`);
    const b1 = await createQuestion(client, topics[1], `B satu ${tag}`);
    const testId = await createDraft(client, periodId, `Tes Agama ${tag}`, [a1.id, b1.id, a2.id]);

    await loginAsAdmin(page);
    await page.getByRole("button", { name: "Data Tes", exact: true }).click();
    await page.getByRole("link", { name: "Daftar Tes", exact: true }).click();
    await expect(page).toHaveURL(/\/data-tes\/daftar$/);

    const chips = row(page, testId).getByLabel(/^Mata pelajaran tes \d+$/);
    // Dua kartu terpisah, diurutkan dari jumlah soal terbanyak.
    await expect(chips).toContainText(`${nameAgama} ${tagX} · 2 soal`);
    await expect(chips).toContainText(`${nameAgama} ${tagXI} · 1 soal`);

    await row(page, testId).getByRole("button", { name: `Ubah tes ${testId}` }).click();
    const form = page.getByRole("dialog", { name: "Ubah rancangan tes", exact: true });
    await expect(form.getByLabel("Mata pelajaran soal terpilih")).toContainText(`${nameAgama} ${tagX} · 2 soal`);
    await expect(form.getByLabel("Mata pelajaran soal terpilih")).toContainText(`${nameAgama} ${tagXI} · 1 soal`);
  } finally {
    await cleanup(client, periodId, topics);
    await client.end();
  }
});
