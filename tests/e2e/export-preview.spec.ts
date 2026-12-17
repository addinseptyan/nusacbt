import { expectValue } from "./native-controls";
import { expect, test } from "@playwright/test";

import { cleanupAttemptFixture, seedAttemptFixture, type AttemptFixture } from "./exam-attempt-helpers";
import { loginAsAdmin } from "./helpers";
import { testDatabase } from "./question-helpers";

test("ekspor Excel menampilkan pratinjau dan memakai nama file dari admin", async ({ page, request }) => {
  test.setTimeout(120_000);
  const client = testDatabase(); await client.connect();
  let fixture: AttemptFixture | null = null;
  try {
    fixture = await seedAttemptFixture(client);
    // Rekap hanya menghitung pengerjaan selesai; satu pengerjaan cukup untuk pratinjau berisi baris.
    await client.query(
      `INSERT INTO exam_attempts(run_id,exam_test_id,period_id,kind,participant_identity_id,student_id,student_name_snapshot,
        participant_number_snapshot,class_name_snapshot,test_name_snapshot,run_label_snapshot,time_zone_snapshot,
        started_at,deadline,question_count,completed_at,completion_reason,correct_count,answered_count)
       SELECT r.id,r.exam_test_id,r.period_id,r.kind,$2,$3,$4,$5,$6,t.name,r.label,r.time_zone,
        '2026-03-01T02:50:00Z','2026-03-01T04:00:00Z',1,'2026-03-01T03:00:00Z','submitted',1,1
       FROM exam_schedule_runs r JOIN exam_tests t ON t.id=r.exam_test_id WHERE r.id=$1`,
      [fixture.runId, fixture.login.identityA, fixture.login.studentA, fixture.login.studentAName, `N-A-${fixture.login.suffix}`, `XI PRATINJAU ${fixture.login.suffix}`],
    );
    // Jadwal fixture berjenis makeup; filter Rekap default ke regular, jadi kategori harus eksplisit.
    const rekapQuery = `tes=${fixture.login.activeTest}&kategori=makeup&dari=2000-01-01&sampai=2100-12-31&zona=WIB`;
    const monitoringQuery = `tes=${fixture.login.activeTest}&dari=2000-01-01&sampai=2100-12-31&zona=WIB`;
    await loginAsAdmin(page);

    // Rekap hasil tes
    await page.goto(`/laporan/rekap?${rekapQuery}`);
    await page.getByRole("link", { name: "Unduh Excel" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Pratinjau ekspor Excel" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("tab", { name: /^Rekap/ })).toBeVisible();
    await expect(dialog.getByRole("tab", { name: /^Pengerjaan/ })).toBeVisible();
    await expect(dialog.getByRole("tab", { name: /^Informasi/ })).toBeVisible();
    await expect(dialog.locator("th", { hasText: "Nama" }).first()).toBeVisible();
    await expectValue(dialog.getByLabel("Nama file"), "rekap-hasil-nusacbt");
    await dialog.getByRole("tab", { name: /^Pengerjaan/ }).click();
    await expect(dialog.locator("th", { hasText: "Kelas snapshot" })).toBeVisible();

    await dialog.getByLabel("Nama file").fill("Rekap Kelas X Ganjil");
    const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Unduh", exact: true }).click()]);
    expect(download.suggestedFilename()).toBe("Rekap Kelas X Ganjil.xlsx");
    await expect(dialog).toBeHidden();

    // Batal menutup dialog tanpa mengunduh
    await page.getByRole("link", { name: "Unduh Excel" }).first().click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Batal" }).click();
    await expect(dialog).toBeHidden();

    // Monitoring tes memakai dialog yang sama
    await page.goto(`/data-tes/monitoring?${monitoringQuery}`);
    await page.getByRole("link", { name: "Ekspor .xlsx" }).click();
    const monitoring = page.getByRole("dialog", { name: "Pratinjau ekspor Excel" });
    await expect(monitoring).toBeVisible();
    await expectValue(monitoring.getByLabel("Nama file"), "monitoring-tes-nusacbt");
    await expect(monitoring.locator("th", { hasText: "Nama peserta" })).toBeVisible();
    const [monitoringDownload] = await Promise.all([page.waitForEvent("download"), monitoring.getByRole("button", { name: "Unduh", exact: true }).click()]);
    expect(monitoringDownload.suggestedFilename()).toBe("monitoring-tes-nusacbt.xlsx");

    // Server membersihkan nama yang berbahaya
    const named = await page.request.get(`/data-tes/monitoring/unduh?${monitoringQuery}&nama=${encodeURIComponent("../laporan: final.xlsx")}`);
    expect(named.status()).toBe(200);
    expect(named.headers()["content-disposition"]).toContain('filename="laporan- final.xlsx"');

    // Pratinjau: data JSON dengan batas baris, no-store, dan tetap dijaga izin
    const preview = await page.request.get(`/laporan/rekap/pratinjau?${rekapQuery}`);
    expect(preview.status()).toBe(200);
    expect(preview.headers()["cache-control"]).toContain("no-store");
    const body = await preview.json() as { sheets: Array<{ name: string; rows: string[][]; totalRows: number }> };
    expect(body.sheets.map((sheet) => sheet.name)).toEqual(["Rekap", "Pengerjaan", "Informasi"]);
    for (const sheet of body.sheets) expect(sheet.rows.length).toBeLessThanOrEqual(10);
    expect(JSON.stringify(body)).not.toContain(fixture.login.questionSecret);

    expect((await page.request.get("/laporan/rekap/pratinjau?tes=1&tes=1")).status()).toBe(400);
    expect((await page.request.get("/data-tes/monitoring/pratinjau?tes=1&tes=2")).status()).toBe(400);
    expect((await request.get(`/laporan/rekap/pratinjau?${rekapQuery}`, { failOnStatusCode: false })).status()).toBe(401);
    expect((await request.get(`/data-tes/monitoring/pratinjau?${monitoringQuery}`, { failOnStatusCode: false })).status()).toBe(401);
  } finally {
    if (fixture) await cleanupAttemptFixture(client, fixture);
    await client.end();
  }
});
