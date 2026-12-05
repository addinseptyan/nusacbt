import { expect, test, type Locator } from "@playwright/test";
import sharp from "sharp";
import { buildQuestionDocx } from "../../src/lib/question-docx-export.mjs";
import { loginAsAdmin } from "./helpers";
import { cleanupTopics, createTopic, selectComboboxOption, suffix, testDatabase } from "./question-helpers";

// Soal dengan teks - gambar - teks harus tampil dengan urutan yang sama di pratinjau impor dan detail soal.
async function imageBetweenText(tag: string) {
  const png = await sharp({ create: { width: 320, height: 120, channels: 3, background: "#3366cc" } }).png().toBuffer();
  const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
  const first = `Teks pertama ${tag}`;
  const second = `Teks kedua ${tag}`;
  const docx = await buildQuestionDocx([{
    topicName: "Posisi gambar",
    promptText: `${first}\n${second}`,
    promptRich: { type: "doc", content: [paragraph(first), paragraph(second)] },
    promptImage: png,
    promptImageMime: "image/png",
    promptImageIndex: 1,
    options: ["A", "B", "C", "D", "E"].map((letter) => ({ text: `Pilihan ${letter} ${tag}` })),
    correctOption: "A",
  }]);
  return { buffer: Buffer.from(docx), first, second };
}

/** Teks pertama harus di atas gambar, dan gambar harus di atas teks kedua. */
async function expectTextImageText(scope: Locator, first: string, second: string, alt: string) {
  const top = await scope.getByText(first, { exact: true }).first().boundingBox();
  const picture = await scope.getByRole("img", { name: alt }).first().boundingBox();
  const bottom = await scope.getByText(second, { exact: true }).first().boundingBox();
  expect(top && picture && bottom).toBeTruthy();
  expect(top!.y).toBeLessThan(picture!.y);
  expect(picture!.y).toBeLessThan(bottom!.y);
}

test("gambar di antara dua teks tetap di antaranya di pratinjau impor, setelah disimpan, dan di detail soal", async ({ page }) => {
  const tag = suffix();
  const client = testDatabase();
  await client.connect();
  const topics: string[] = [];
  try {
    const topicId = await createTopic(client, `Posisi Gambar ${tag}`);
    topics.push(topicId);
    const { buffer, first, second } = await imageBetweenText(tag);

    await loginAsAdmin(page);
    await page.goto("/data-modul/import-soal");
    await selectComboboxOption(page, "Topik / mata pelajaran", `Posisi Gambar ${tag}`);
    await page.getByLabel("File Word").setInputFiles({ name: "posisi-gambar.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer });
    await page.getByRole("button", { name: "Periksa pratinjau" }).click();
    await expect(page.getByRole("heading", { name: "Pratinjau soal" })).toBeVisible();
    await expectTextImageText(page.locator("main"), first, second, "Gambar soal 1");

    await page.getByRole("button", { name: /^Import \d+ Soal Valid( ke .+)?$/ }).click();
    const confirm = page.getByRole("dialog", { name: "Simpan hasil impor?" });
    await confirm.getByRole("button", { name: "Ya, simpan impor" }).click();
    await expect(page.getByRole("status").filter({ hasText: "1 soal berhasil ditambahkan" })).toBeVisible();

    const saved = await client.query<{ id: string; prompt_image_index: number | null }>(
      "SELECT id::text, prompt_image_index FROM question_bank WHERE topic_id=$1::bigint AND prompt_text LIKE $2",
      [topicId, `%${tag}%`],
    );
    expect(saved.rows).toHaveLength(1);
    expect(saved.rows[0].prompt_image_index).toBe(1);

    await page.goto(`/data-modul/soal?topik=${topicId}`);
    await page.getByRole("button", { name: `Lihat soal ${saved.rows[0].id}` }).click();
    const detail = page.getByRole("dialog", { name: "Detail soal" });
    await expect(detail).toBeVisible();
    await expect(detail.getByText(first, { exact: true })).toBeVisible();
    await expectTextImageText(detail, first, second, "Gambar soal");
  } finally {
    await cleanupTopics(client, topics);
    await client.end();
  }
});
