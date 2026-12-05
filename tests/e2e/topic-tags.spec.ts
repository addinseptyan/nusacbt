import { expect, test, type Locator, type Page } from "@playwright/test";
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

async function openEditor(page: Page, name?: string): Promise<Locator> {
  if (name) await page.getByRole("button", { name: `Ubah mata pelajaran ${name}`, exact: true }).click();
  else await page.getByRole("button", { name: "Tambah mata pelajaran", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: name ? "Ubah mata pelajaran" : "Tambah mata pelajaran" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("registri tag: tag yang tidak lagi dipakai tetap ada dan bisa dihapus, tag yang masih dipakai tidak bisa", async ({ page }) => {
  test.setTimeout(120_000);
  const client = testDatabase(); await client.connect(); const tag = suffix(); const topics: string[] = [];
  const subject = `Mapel Registri ${tag}`, tagLife = `Tag Hidup ${tag}`, tagKeep = `Tag Pakai ${tag}`;
  try {
    await loginAsAdmin(page);
    await page.goto("/data-modul/topik");

    // 1. Tambah mata pelajaran dengan dua tag.
    let editor = await openEditor(page);
    await editor.getByLabel("Nama mata pelajaran").fill(subject);
    await editor.getByLabel("Tag pengelompokan (opsional)").fill(`${tagLife}, ${tagKeep}`);
    await editor.getByRole("button", { name: "Tambah tag" }).click();
    await editor.getByRole("button", { name: "Simpan mata pelajaran" }).click();
    await expect(editor).toBeHidden();
    topics.push((await client.query<{ id: string }>("SELECT id::text AS id FROM question_topics WHERE name=$1", [subject])).rows[0].id);

    // 2. Lepas tagLife dari mata pelajaran tersebut.
    editor = await openEditor(page, subject);
    await editor.getByRole("button", { name: `Hapus tag ${tagLife}`, exact: true }).click();
    await editor.getByRole("button", { name: "Simpan mata pelajaran" }).click();
    await expect(editor).toBeHidden();

    // 3. tagLife tetap ada di daftar dengan nol pemakaian dan bisa dihapus; tagKeep tidak.
    await page.getByRole("link", { name: "Tag Mata Pelajaran", exact: true }).click();
    await expect(page).toHaveURL(/\/data-modul\/tag$/);
    const rowOf = (text: string) => page.getByRole("list", { name: "Daftar tag mata pelajaran" }).getByRole("listitem").filter({ has: page.getByText(text, { exact: true }) });
    await expect(rowOf(tagLife)).toContainText("0 mata pelajaran");
    await expect(rowOf(tagKeep)).toContainText("1 mata pelajaran");
    await expect(page.getByRole("button", { name: `Hapus tag ${tagKeep}`, exact: true })).toHaveCount(0);

    // 4. Hapus tag yang tidak dipakai.
    await page.getByRole("button", { name: `Hapus tag ${tagLife}`, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Hapus tag?", exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Ya, hapus tag", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(rowOf(tagLife)).toHaveCount(0);
    const left = await client.query<{ n: string }>("SELECT count(*)::text AS n FROM topic_tags WHERE lower(name)=lower($1)", [tagLife]);
    expect(left.rows[0].n).toBe("0");
    // tagKeep tetap ada di registri dan di mata pelajaran.
    await expect(rowOf(tagKeep)).toContainText("1 mata pelajaran");
  } finally {
    await cleanupTopics(client, topics);
    await client.query("DELETE FROM topic_tags WHERE lower(name)=lower($1) OR lower(name)=lower($2)", [tagLife, tagKeep]);
    await client.end();
  }
});
