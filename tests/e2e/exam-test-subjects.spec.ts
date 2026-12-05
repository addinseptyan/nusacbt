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
