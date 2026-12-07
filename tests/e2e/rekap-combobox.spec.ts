import { expect, test } from "@playwright/test";

import { cleanupAttemptFixture, seedAttemptFixture, type AttemptFixture } from "./exam-attempt-helpers";
import { loginAsAdmin } from "./helpers";
import { testDatabase } from "./question-helpers";

test("dropdown Tes di filter rekap tampil penuh dan tidak terpotong kartu filter", async ({ page }) => {
  test.setTimeout(90_000);
  const client = testDatabase(); await client.connect();
  let fixture: AttemptFixture | null = null;
  try {
    fixture = await seedAttemptFixture(client);
    // Beberapa tes agar daftar dropdown cukup tinggi untuk menguji pemotongan.
    const cols = (await client.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='exam_tests' AND column_name NOT IN ('id','name')")).rows.map((r) => `"${r.column_name}"`).join(",");
    for (let i = 1; i <= 5; i += 1) {
      await client.query(`INSERT INTO exam_tests (name, ${cols}) SELECT $1, ${cols} FROM exam_tests WHERE id=$2`, [`Rekap uji ${i} ${fixture.login.suffix}`, fixture.login.activeTest]);
    }

    await page.setViewportSize({ width: 1280, height: 1000 });
    await loginAsAdmin(page);
    await page.goto("/laporan/rekap");
    await page.getByRole("combobox", { name: "Tes", exact: true }).click();
    const search = page.getByPlaceholder("Cari nama tes, tag, atau periode (multi kata)...");
    await expect(search).toBeVisible();

    // Titik tepi bawah dropdown harus milik dropdown itu sendiri, bukan elemen di luar kartu.
    const result = await search.evaluate((el) => {
      const popover = el.closest("div.absolute") as HTMLElement;
      const r = popover.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.bottom - 6);
      return { owned: Boolean(hit) && popover.contains(hit), bottom: r.bottom, viewport: window.innerHeight };
    });
    expect(result.bottom).toBeLessThanOrEqual(result.viewport);
    expect(result.owned).toBe(true);
  } finally {
    if (fixture) {
      await client.query("DELETE FROM exam_tests WHERE name LIKE $1", [`Rekap uji % ${fixture.login.suffix}`]);
      await cleanupAttemptFixture(client, fixture);
    }
    await client.end();
  }
});
