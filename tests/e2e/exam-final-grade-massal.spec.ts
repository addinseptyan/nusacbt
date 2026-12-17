import { expect, test, type Page } from "@playwright/test";

import { cleanupAttemptFixture, seedAttemptFixture, seedAttemptToken, startWithToken, type AttemptFixture } from "./exam-attempt-helpers";
import { loginAsAdmin } from "./helpers";
import { loginParticipant, loginTestDatabase, resetLoginGlobal } from "./participant-login-helpers";

test.use({ actionTimeout: 15_000 });
const baseURL = "http://127.0.0.1:3100";

async function finish(page: Page) {
  await page.locator('button[role="radio"][value="D"]').check();
  await expect(page.getByText("Tersimpan di server", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Kumpulkan tes" }).click();
  await page.getByRole("button", { name: "Ya, kumpulkan" }).click();
  await expect(page.getByText("PENGERJAAN SELESAI")).toBeVisible();
}

test("ubah metode massal memakai revisi per tes dan mengubah metode tes yang dipilih", async ({ browser }) => {
  test.setTimeout(240_000);
  const client = loginTestDatabase(); await client.connect(); await resetLoginGlobal(client);
  let f: AttemptFixture | undefined;
  const participantContext = await browser.newContext({ baseURL }); const participant = await participantContext.newPage();
  const adminContext = await browser.newContext({ baseURL }); const admin = await adminContext.newPage();
  try {
    f = await seedAttemptFixture(client, 0);
    await client.query("UPDATE exam_work_settings SET submission_window_minutes=10080 WHERE id=1");
    await seedAttemptToken(client, f, "global", "987654");

    // Satu peserta menyelesaikan pengerjaan supaya tes punya status siap dan bisa dipilih.
    await loginParticipant(participant, f.login.username, f.login.passwordA);
    await startWithToken(participant, f.runId, "987654");
    await finish(participant);

    await loginAsAdmin(admin);
    await admin.goto("/data-tes/nilai-akhir");
    await admin.getByLabel(`Pilih ${f.login.activeName}`).check();
    await admin.getByRole("button", { name: /^Ubah metode \(1 tes\)$/ }).click();

    const dialog = admin.getByRole("dialog", { name: "Ubah metode 1 tes?" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(`${f.login.activeName}`);
    await expect(dialog).toContainText("Tertinggi → Rata-rata");
    await expect(dialog).toContainText("1 peserta");
    // Pilihan metode tujuan berbentuk kartu; metode saat ini belum ada di sini, jadi default Rata-rata dipilih.
    await expect(dialog.getByRole("radio", { name: "Rata-rata" })).toBeChecked();
    await dialog.getByRole("button", { name: "Ya, ubah metode" }).click();
    await expect(dialog).toBeHidden();
    await expect(admin.getByText("Metode 1 tes diubah ke Rata-rata")).toBeVisible();

    const saved = await client.query<{ method: string; revision: string }>(
      "SELECT method,revision::text AS revision FROM exam_final_grade_settings WHERE exam_test_id=$1::bigint", [f.login.activeTest],
    );
    expect(saved.rows[0]).toEqual({ method: "average", revision: "1" });
    const audit = await client.query<{ action: string; old_value: string; new_value: string }>(
      "SELECT action,old_value,new_value FROM exam_final_grade_operations WHERE exam_test_id=$1::bigint AND action='method'", [f.login.activeTest],
    );
    expect(audit.rows).toEqual([{ action: "method", old_value: "highest", new_value: "average" }]);
  } finally {
    await admin.close().catch(() => {});
    await adminContext.close().catch(() => {});
    await participant.close().catch(() => {});
    await participantContext.close().catch(() => {});
    if (f) await cleanupAttemptFixture(client, f).catch(() => {});
    await client.end().catch(() => {});
  }
});
