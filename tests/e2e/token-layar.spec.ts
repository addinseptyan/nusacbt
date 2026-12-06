import { expect, test } from "@playwright/test";

import { loginAsAdmin } from "./helpers";
import { testDatabase } from "./question-helpers";
import { cleanupTokens, confirmIssue, issueForm, tokenBaseline, visibleCode } from "./token-helpers";

test("token layar penuh mengisi jendela browser, mengikuti ukuran jendela, dan menyembunyikan kode saat tidak berlaku", async ({ page, context, browser }) => {
  test.setTimeout(120_000);
  const client = testDatabase(); await client.connect(); const before = await tokenBaseline(client);
  try {
    await loginAsAdmin(page);
    await page.getByRole("button", { name: "Data Tes", exact: true }).click(); await page.getByRole("link", { name: "Token", exact: true }).click();
    await expect(page).toHaveURL(/\/data-tes\/token$/);
    const form = await issueForm(page, "global", "15"); await confirmIssue(form);
    const code = await visibleCode(page);
    const id = (await client.query<{ id: string }>("SELECT id::text AS id FROM exam_access_tokens WHERE scope='global' AND revoked_at IS NULL ORDER BY issued_at DESC, id DESC LIMIT 1")).rows[0].id;

    // Tombol di menu Token membuka tampilan penuh di tab baru.
    const popup = context.waitForEvent("page");
    await page.getByRole("link", { name: "Buka layar penuh kode token global" }).click();
    const full = await popup; await full.waitForLoadState("domcontentloaded");
    await expect(full).toHaveURL(new RegExp(`/data-tes/token/layar/${id}$`));
    await expect(full.getByRole("button", { name: "Data Tes", exact: true })).toHaveCount(0);
    const field = full.getByLabel(`Kode token ${id}`, { exact: true });
    await expect(field).toHaveText(code);

    // Ukuran kode mengikuti jendela browser, termasuk saat layar dibagi dua.
    await full.setViewportSize({ width: 1100, height: 420 });
    let box = await field.boundingBox(); expect(box).not.toBeNull();
    expect(box!.width).toBeLessThanOrEqual(1100); expect(box!.height).toBeLessThanOrEqual(420); expect(box!.width).toBeGreaterThan(1100 * 0.6);
    const wideFont = parseFloat(await field.evaluate((el) => getComputedStyle(el).fontSize));
    await full.setViewportSize({ width: 520, height: 760 });
    box = await field.boundingBox(); expect(box).not.toBeNull();
    expect(box!.width).toBeLessThanOrEqual(520); expect(box!.width).toBeGreaterThan(520 * 0.6);
    const narrowFont = parseFloat(await field.evaluate((el) => getComputedStyle(el).fontSize));
    expect(narrowFont).toBeLessThan(wideFont);

    // Pengunjung tanpa login tidak menerima kode di HTML.
    const anonymous = await browser.newContext();
    try {
      const anonPage = await anonymous.newPage();
      await anonPage.goto(`/data-tes/token/layar/${id}`);
      expect(await anonPage.content()).not.toContain(code);
    } finally { await anonymous.close(); }

    // Setelah token dicabut, kode tidak lagi ditampilkan.
    await page.reload();
    await page.getByRole("button", { name: `Cabut token ${id}` }).click();
    await page.getByRole("dialog", { name: "Cabut token?" }).getByRole("button", { name: "Ya, cabut token" }).click();
    await full.reload();
    await expect(full.getByLabel(`Kode token ${id}`, { exact: true })).toHaveCount(0);
    await expect(full.getByText("Token ini tidak berlaku lagi")).toBeVisible();
    expect(await full.content()).not.toContain(code);
  } finally { await cleanupTokens(client, before, []); await client.end(); }
});
