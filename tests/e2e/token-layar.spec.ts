import { expect, test, type Locator, type Page } from "@playwright/test";

import { loginAsAdmin } from "./helpers";
import { testDatabase } from "./question-helpers";
import { cleanupTokens, confirmIssue, globalPanel, issueForm, tokenBaseline, visibleCode } from "./token-helpers";

async function expectNearFullWindow(page: Page, dialog: Locator) {
  // Ukuran dibaca berulang karena dialog masih berganti ukuran setelah dibuka atau setelah jendela diubah.
  await expect.poll(async () => {
    const viewport = page.viewportSize(); const box = await dialog.boundingBox();
    if (!viewport || !box) return false;
    const w = box.width / viewport.width; const h = box.height / viewport.height;
    return w >= 0.85 && w <= 0.9 && h >= 0.85 && h <= 0.9;
  }, { timeout: 5_000 }).toBe(true);
}

async function openTokenMenu(page: Page) {
  await page.getByRole("button", { name: "Data Tes", exact: true }).click(); await page.getByRole("link", { name: "Token", exact: true }).click();
  await expect(page).toHaveURL(/\/data-tes\/token$/);
}

test("layar penuh token tampil sebagai modal 85-90% jendela di tab yang sama, dari menu Token dan dashboard", async ({ page, context }) => {
  test.setTimeout(120_000);
  const client = testDatabase(); await client.connect(); const before = await tokenBaseline(client);
  try {
    await loginAsAdmin(page);
    await openTokenMenu(page);
    const form = await issueForm(page, "global", "15"); await confirmIssue(form);
    const code = await visibleCode(page);
    const id = (await client.query<{ id: string }>("SELECT id::text AS id FROM exam_access_tokens WHERE scope='global' AND revoked_at IS NULL ORDER BY issued_at DESC, id DESC LIMIT 1")).rows[0].id;

    const tabs = context.pages().length;
    await page.getByRole("button", { name: "Buka layar penuh kode token global" }).click();
    const dialog = page.getByRole("dialog", { name: "Token layar penuh" });
    await expect(dialog).toBeVisible();
    expect(context.pages().length).toBe(tabs);
    const field = dialog.getByLabel(`Kode token ${id}`, { exact: true });
    await expect(field).toHaveText(code);
    await expectNearFullWindow(page, dialog);
    await expect.poll(() => field.evaluate((el) => el.scrollWidth <= el.parentElement!.clientWidth)).toBe(true);

    // Ukuran mengikuti jendela browser saat layar dibagi dengan aplikasi lain.
    await page.setViewportSize({ width: 900, height: 620 });
    await expectNearFullWindow(page, dialog);
    await expect(field).toHaveText(code);
    await page.keyboard.press("Escape"); await expect(dialog).toBeHidden();

    // Entry point kedua: kartu Token Live di dashboard, tetap di tab yang sama.
    await page.goto("/");
    await page.getByRole("button", { name: `Buka layar penuh kode live token ${id}` }).click();
    const dashboardDialog = page.getByRole("dialog", { name: "Token layar penuh" });
    await expect(dashboardDialog.getByLabel(`Kode token ${id}`, { exact: true })).toHaveText(code);
    await expectNearFullWindow(page, dashboardDialog);
    expect(context.pages().length).toBe(tabs);
    await page.keyboard.press("Escape"); await expect(dashboardDialog).toBeHidden();
  } finally { await cleanupTokens(client, before, []); await client.end(); }
});

test("rotasi otomatis: modal pindah ke kode token global baru tanpa memuat ulang halaman", async ({ page }) => {
  test.setTimeout(150_000);
  const client = testDatabase(); await client.connect(); const before = await tokenBaseline(client);
  const previous = (await client.query<{ enabled: boolean; duration_minutes: number }>("SELECT enabled, duration_minutes FROM global_token_auto_rotate WHERE id = 1")).rows[0];
  try {
    await client.query("UPDATE global_token_auto_rotate SET enabled = true, duration_minutes = 15 WHERE id = 1");
    await loginAsAdmin(page);
    await openTokenMenu(page); // rotasi otomatis menerbitkan token global saat halaman dimuat
    const id1 = (await client.query<{ id: string }>("SELECT id::text AS id FROM exam_access_tokens WHERE scope='global' AND revoked_at IS NULL ORDER BY issued_at DESC, id DESC LIMIT 1")).rows[0].id;
    const code1 = await visibleCode(page);

    await page.getByRole("button", { name: "Buka layar penuh kode token global" }).click();
    const dialog = page.getByRole("dialog", { name: "Token layar penuh" });
    await expect(dialog.getByLabel(`Kode token ${id1}`, { exact: true })).toHaveText(code1);
    await expect(dialog.getByText("Rotasi otomatis aktif")).toBeVisible();
    await page.evaluate(() => { (window as unknown as { __tanpaReload: string }).__tanpaReload = "ya"; });

    // Token lama kedaluwarsa. Modal yang sedang terbuka harus menampilkan token baru sendiri.
    await client.query("WITH m AS (SELECT clock_timestamp() AS t) UPDATE exam_access_tokens SET issued_at = m.t - interval '16 minutes', expires_at = m.t - interval '1 minute' FROM m WHERE id = $1::bigint", [id1]);
    await expect.poll(async () => (await client.query<{ id: string }>("SELECT id::text AS id FROM exam_access_tokens WHERE scope='global' AND revoked_at IS NULL AND expires_at > clock_timestamp() ORDER BY issued_at DESC, id DESC LIMIT 1")).rows[0]?.id ?? null, { timeout: 30_000 }).not.toBe(id1);
    await expect.poll(async () => (await client.query("SELECT 1 FROM exam_access_tokens WHERE scope='global' AND revoked_at IS NULL AND expires_at > clock_timestamp()")).rowCount, { timeout: 30_000 }).toBeGreaterThan(0);
    const id2 = (await client.query<{ id: string }>("SELECT id::text AS id FROM exam_access_tokens WHERE scope='global' AND revoked_at IS NULL AND expires_at > clock_timestamp() ORDER BY issued_at DESC, id DESC LIMIT 1")).rows[0].id;
    const code2 = (await dialog.getByLabel(`Kode token ${id2}`, { exact: true }).textContent({ timeout: 30_000 }))!;
    expect(code2).toMatch(/^[0-9]{6}$/);
    expect(code2).not.toBe(code1);
    expect(await page.evaluate(() => (window as unknown as { __tanpaReload?: string }).__tanpaReload)).toBe("ya");
  } finally {
    await client.query("UPDATE global_token_auto_rotate SET enabled = $1, duration_minutes = $2 WHERE id = 1", [previous.enabled, previous.duration_minutes]);
    await cleanupTokens(client, before, []); await client.end();
  }
});

test("modal tidak lagi menampilkan kode saat token global dicabut", async ({ page, context }) => {
  test.setTimeout(120_000);
  const client = testDatabase(); await client.connect(); const before = await tokenBaseline(client);
  try {
    await loginAsAdmin(page);
    await openTokenMenu(page);
    const form = await issueForm(page, "global", "15"); await confirmIssue(form);
    const code = await visibleCode(page);
    const id = (await client.query<{ id: string }>("SELECT id::text AS id FROM exam_access_tokens WHERE scope='global' AND revoked_at IS NULL ORDER BY issued_at DESC, id DESC LIMIT 1")).rows[0].id;
    await page.getByRole("button", { name: "Buka layar penuh kode token global" }).click();
    const dialog = page.getByRole("dialog", { name: "Token layar penuh" });
    await expect(dialog.getByLabel(`Kode token ${id}`, { exact: true })).toHaveText(code);

    // Pencabutan dilakukan dari tab lain pada sesi yang sama; modal harus ikut berubah.
    const other = await context.newPage();
    await other.goto("/data-tes/token");
    await other.getByRole("button", { name: `Cabut token ${id}` }).click();
    await other.getByRole("dialog", { name: "Cabut token?" }).getByRole("button", { name: "Ya, cabut token" }).click();
    await other.close();

    await expect(dialog.getByText("Tidak ada token global aktif")).toBeVisible({ timeout: 15_000 });
    await expect(dialog.getByLabel(`Kode token ${id}`, { exact: true })).toHaveCount(0);
    expect(await dialog.innerText()).not.toContain(code);
    await page.keyboard.press("Escape"); await expect(dialog).toBeHidden();
    await expect(globalPanel(page)).toBeVisible();
  } finally { await cleanupTokens(client, before, []); await client.end(); }
});

test("modal tetap terbuka saat token habis masa berlakunya dari menu Token; hanya pengguna yang menutupnya", async ({ page }) => {
  test.setTimeout(120_000);
  const client = testDatabase(); await client.connect(); const before = await tokenBaseline(client);
  try {
    await loginAsAdmin(page);
    await openTokenMenu(page);
    const form = await issueForm(page, "global", "15"); await confirmIssue(form);
    const code = await visibleCode(page);
    const id = (await client.query<{ id: string }>("SELECT id::text AS id FROM exam_access_tokens WHERE scope='global' AND revoked_at IS NULL ORDER BY issued_at DESC, id DESC LIMIT 1")).rows[0].id;
    await page.getByRole("button", { name: "Buka layar penuh kode token global" }).click();
    const dialog = page.getByRole("dialog", { name: "Token layar penuh" });
    await expect(dialog.getByLabel(`Kode token ${id}`, { exact: true })).toHaveText(code);

    await client.query("WITH m AS (SELECT clock_timestamp() AS t) UPDATE exam_access_tokens SET issued_at = m.t - interval '16 minutes', expires_at = m.t - interval '1 minute' FROM m WHERE id = $1::bigint", [id]);
    await expect(dialog.getByText("Token ini tidak berlaku lagi")).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(7_000); // beberapa siklus polling setelah token habis
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel(`Kode token ${id}`, { exact: true })).toHaveCount(0);
    expect(await dialog.innerText()).not.toContain(code);

    await page.keyboard.press("Escape"); await expect(dialog).toBeHidden();
  } finally { await cleanupTokens(client, before, []); await client.end(); }
});

test("modal dari dashboard tetap terbuka saat kartu token hilang dari Token Live karena habis", async ({ page }) => {
  test.setTimeout(120_000);
  const client = testDatabase(); await client.connect(); const before = await tokenBaseline(client);
  try {
    await loginAsAdmin(page);
    await openTokenMenu(page);
    const form = await issueForm(page, "global", "15"); await confirmIssue(form);
    const code = await visibleCode(page);
    const id = (await client.query<{ id: string }>("SELECT id::text AS id FROM exam_access_tokens WHERE scope='global' AND revoked_at IS NULL ORDER BY issued_at DESC, id DESC LIMIT 1")).rows[0].id;

    await page.goto("/");
    await page.getByRole("button", { name: `Buka layar penuh kode live token ${id}` }).click();
    const dialog = page.getByRole("dialog", { name: "Token layar penuh" });
    await expect(dialog.getByLabel(`Kode token ${id}`, { exact: true })).toHaveText(code);

    // Token habis dalam beberapa detik saat modal terbuka (durasi 15 menit tetap konsisten dengan constraint).
    await client.query("WITH m AS (SELECT clock_timestamp() AS t) UPDATE exam_access_tokens SET issued_at = m.t - interval '14 minutes 57 seconds', expires_at = m.t + interval '3 seconds' FROM m WHERE id = $1::bigint", [id]);
    await expect(dialog.getByText("Token ini tidak berlaku lagi")).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(7_000);
    await expect(dialog).toBeVisible();
    expect(await dialog.innerText()).not.toContain(code);

    await page.keyboard.press("Escape"); await expect(dialog).toBeHidden();
  } finally { await cleanupTokens(client, before, []); await client.end(); }
});
