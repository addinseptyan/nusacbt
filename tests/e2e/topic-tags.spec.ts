import { expect, test, type Page } from "@playwright/test";
import pg from "pg";

import { loginAsAdmin } from "./helpers";
import { cleanupTopics, suffix, testDatabase } from "./question-helpers";

function signature(tags: string[]) {
  return tags.length === 0 ? "" : tags.map((tag) => tag.toLowerCase()).sort().join("\x1f");
}
async function createTopicWithTags(client: pg.Client, name: string, tags: string[]) {
  return (await client.query<{ id: string }>(
    "INSERT INTO question_topics(name, tags, tags_signature) VALUES($1, $2::text[], $3) RETURNING id::text AS id",
    [name, tags, signature(tags)],
  )).rows[0].id;
}
async function tagsOf(client: pg.Client, ids: string[]) {
  return (await client.query<{ id: string; tags: string[] }>("SELECT id::text AS id, tags FROM question_topics WHERE id = ANY($1::bigint[]) ORDER BY id", [ids])).rows;
}
async function openTagPage(page: Page) {
  await loginAsAdmin(page);
  await page.getByRole("button", { name: "Data Modul", exact: true }).click();
  await page.getByRole("link", { name: "Tag Mata Pelajaran", exact: true }).click();
  await expect(page).toHaveURL(/\/data-modul\/tag$/);
  await expect(page.getByRole("heading", { name: "Tag Mata Pelajaran", exact: true })).toBeVisible();
}
function tagRow(page: Page, tag: string) {
  return page.getByRole("list", { name: "Daftar tag mata pelajaran" }).getByRole("listitem").filter({ has: page.getByText(tag, { exact: true }) });
}

// Semua data fiktif dan testDatabase() menolak DB lain.
test("halaman Tag Mata Pelajaran mengubah nama tag ke semua mapel dan menggabung tag ganda", async ({ page }) => {
  test.setTimeout(120_000);
  const client = testDatabase(); await client.connect(); const tag = suffix(); const topics: string[] = [];
  const tagA = `Tag A ${tag}`, tagB = `Tag B ${tag}`, tagC = `Tag C ${tag}`;
  try {
    topics.push(await createTopicWithTags(client, `Mapel Satu ${tag}`, [tagA]));
    topics.push(await createTopicWithTags(client, `Mapel Dua ${tag}`, [tagA, tagB]));

    await openTagPage(page);
    await expect(tagRow(page, tagA)).toContainText("2 mata pelajaran");
    await expect(tagRow(page, tagB)).toContainText("1 mata pelajaran");

    // Ubah nama: berlaku ke semua mapel yang memakai tag ini.
    await page.getByRole("button", { name: `Ubah tag ${tagA}` }).click();
    const dialog = page.getByRole("dialog", { name: "Ubah nama tag", exact: true });
    await dialog.getByLabel("Nama tag baru").fill(tagC);
    await dialog.getByRole("button", { name: "Simpan nama tag", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(tagRow(page, tagC)).toContainText("2 mata pelajaran");
    await expect(tagRow(page, tagA)).toHaveCount(0);
    let rows = await tagsOf(client, topics);
    expect(rows[0].tags).toEqual([tagC]);
    expect(rows[1].tags.sort()).toEqual([tagB, tagC].sort());

    // Gabung: nama baru yang sudah ada menggabungkan kedua tag tanpa duplikat.
    await page.getByRole("button", { name: `Ubah tag ${tagB}` }).click();
    await dialog.getByLabel("Nama tag baru").fill(tagC);
    await expect(dialog.getByText(`Tag "${tagC}" sudah ada. Keduanya akan digabung.`)).toBeVisible();
    await dialog.getByRole("button", { name: "Simpan nama tag", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(tagRow(page, tagB)).toHaveCount(0);
    await expect(tagRow(page, tagC)).toContainText("2 mata pelajaran");
    rows = await tagsOf(client, topics);
    expect(rows[1].tags).toEqual([tagC]);
    expect(rows[1].tags.length).toBe(1);
  } finally {
    await cleanupTopics(client, topics);
    await client.end();
  }
});

test("ubah nama tag ditolak dan tidak mengubah data jika membuat dua mapel sama", async ({ page }) => {
  test.setTimeout(120_000);
  const client = testDatabase(); await client.connect(); const tag = suffix(); const topics: string[] = [];
  const tagA = `Tag A ${tag}`, tagB = `Tag B ${tag}`;
  try {
    // Nama mapel sama, tag berbeda: sah. Jika tagA diganti tagB, keduanya menjadi identik.
    topics.push(await createTopicWithTags(client, `Agama ${tag}`, [tagA]));
    topics.push(await createTopicWithTags(client, `Agama ${tag}`, [tagB]));
    await openTagPage(page);
    await page.getByRole("button", { name: `Ubah tag ${tagA}` }).click();
    const dialog = page.getByRole("dialog", { name: "Ubah nama tag", exact: true });
    await dialog.getByLabel("Nama tag baru").fill(tagB);
    await dialog.getByRole("button", { name: "Simpan nama tag", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("namanya dan tagnya sama");
    const rows = await tagsOf(client, topics);
    expect(rows.map((r) => r.tags)).toEqual([[tagA], [tagB]]);
  } finally {
    await cleanupTopics(client, topics);
    await client.end();
  }
});
