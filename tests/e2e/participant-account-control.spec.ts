import { expect, test, type Page } from "@playwright/test";
import type pg from "pg";

import { participantAttemptBucket } from "../../src/lib/participant-login-validation.mjs";
import { loginAsAdmin } from "./helpers";
import { cleanupLoginFixture, loginParticipant, loginTestDatabase, openParticipantLogin, resetLoginGlobal, seedLoginFixture, type LoginFixture } from "./participant-login-helpers";

const accountRow = (page: Page, name: string) => page.getByRole("list", { name: "Daftar akun peserta" }).getByRole("listitem").filter({ hasText: name });

async function openAccount(page: Page, period: string) {
  await page.goto(`/data-peserta/akun?periode=${period}`);
  await expect(page.getByRole("heading", { name: "Daftar akun peserta" })).toBeVisible();
}

async function setLoginLock(client: pg.Client, period: string, username: string) {
  await client.query(
    `INSERT INTO participant_login_attempts(bucket_hash,failed_attempts,locked_until,last_attempt_at)
     VALUES($1,5,clock_timestamp()+interval '15 minutes',clock_timestamp())
     ON CONFLICT(bucket_hash) DO UPDATE SET failed_attempts=5,locked_until=EXCLUDED.locked_until,last_attempt_at=clock_timestamp()`,
    [participantAttemptBucket(period, username.toLowerCase())],
  );
}

async function setTokenLock(client: pg.Client, identityId: string) {
  await client.query(
    `INSERT INTO exam_start_token_attempts(participant_identity_id,failed_attempts,locked_until,last_attempt_at)
     VALUES($1,5,clock_timestamp()+interval '15 minutes',clock_timestamp())
     ON CONFLICT(participant_identity_id) DO UPDATE SET failed_attempts=5,locked_until=EXCLUDED.locked_until,last_attempt_at=clock_timestamp()`,
    [identityId],
  );
}

async function loginRow(client: pg.Client, f: LoginFixture) {
  return (await client.query<{ loginEnabled: boolean; passwordHash: string; locked: boolean }>(
    `SELECT i.login_enabled AS "loginEnabled", pw.password_hash AS "passwordHash",
       COALESCE((SELECT t.locked_until > clock_timestamp() FROM exam_start_token_attempts t WHERE t.participant_identity_id = i.id), false) AS locked
     FROM participant_identities i JOIN participant_passwords pw ON pw.participant_identity_id = i.id WHERE i.id = $1::bigint`, [f.identityA],
  )).rows[0];
}

test("login nonaktif menolak sandi benar, aktif lagi mengizinkan, dan reset login membuka kunci tanpa mengubah sandi", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const client = loginTestDatabase(); await client.connect(); await resetLoginGlobal(client);
  const f = await seedLoginFixture(client);
  const context = await browser.newContext({ baseURL: "http://127.0.0.1:3100" }); const participant = await context.newPage();
  try {
    await loginAsAdmin(page); await openAccount(page, f.periodA);
    const row = accountRow(page, f.studentAName);
    const before = await loginRow(client, f);

    await row.getByRole("switch", { name: /^Login aktif / }).click();
    const suspendDialog = page.getByRole("dialog", { name: "Tangguhkan login peserta?" });
    await expect(suspendDialog).toBeVisible();
    await suspendDialog.getByLabel("Alasan penangguhan (opsional)").fill("Pelanggaran tata tertib");
    await suspendDialog.getByRole("button", { name: "Tangguhkan login" }).click();
    await expect(page.getByText("Login peserta dinonaktifkan. Sesi aktif diakhiri.")).toBeVisible();
    await expect(row).toContainText("Ditangguhkan"); await expect(row).toContainText("Alasan penangguhan: Pelanggaran tata tertib");
    expect((await client.query("SELECT suspension_reason FROM participant_identities WHERE id=$1::bigint", [f.identityA])).rows[0].suspension_reason).toBe("Pelanggaran tata tertib");
    expect(await loginRow(client, f)).toMatchObject({ loginEnabled: false, passwordHash: before.passwordHash });

    await openParticipantLogin(participant, f.username, f.passwordA);
    await expect(participant.getByRole("alert").filter({ hasText: "dinonaktifkan oleh pengawas" })).toBeVisible();
    await expect(participant).toHaveURL(/\/peserta\/login/);

    await row.getByRole("switch", { name: /^Login aktif / }).click();
    await expect(page.getByText("Login peserta diaktifkan.")).toBeVisible();
    await expect(row).toContainText("Login aktif");
    expect((await client.query("SELECT suspension_reason FROM participant_identities WHERE id=$1::bigint", [f.identityA])).rows[0].suspension_reason).toBeNull();
    await expect(row).not.toContainText("Alasan penangguhan");
    await loginParticipant(participant, f.username, f.passwordA);

    // Kunci login nyata lalu reset: sesi diakhiri, kunci dibuka, sandi tidak berubah.
    await setLoginLock(client, f.periodA, f.username);
    await page.reload();
    await expect(page.getByRole("alert").filter({ hasText: "kunci login: lima kali username atau kata sandi salah" })).toBeVisible();
    await expect(row).toContainText("Login terkunci");
    await row.getByRole("button", { name: /^Reset login / }).click();
    const dialog = page.getByRole("dialog", { name: "Reset login peserta?" });
    await expect(dialog).toContainText("Sandi, status aktif/nonaktif, dan penempatan kelas tidak diubah.");
    await dialog.getByRole("button", { name: "Reset login", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(row).not.toContainText("Login terkunci");

    const after = await loginRow(client, f);
    expect(after).toMatchObject({ loginEnabled: true, passwordHash: before.passwordHash, locked: false });
    expect((await client.query("SELECT 1 FROM participant_sessions WHERE participant_identity_id=$1", [f.identityA])).rowCount).toBe(0);
    const events = (await client.query<{ event: string; admin: string }>(
      `SELECT a.event, u.username AS admin FROM participant_password_audit a JOIN admin_users u ON u.id = a.admin_id
       WHERE a.participant_identity_id = $1 ORDER BY a.id`, [f.identityA],
    )).rows;
    expect(events).toEqual([
      { event: "disable_login", admin: process.env.TEST_ADMIN_USERNAME },
      { event: "enable_login", admin: process.env.TEST_ADMIN_USERNAME },
      { event: "reset_login", admin: process.env.TEST_ADMIN_USERNAME },
    ]);
    await expect(page.getByRole("list", { name: "Riwayat tindakan akun" })).toContainText("Login peserta di-reset");

    await loginParticipant(participant, f.username, f.passwordA);
  } finally { await cleanupLoginFixture(client, f); await client.end(); await context.close(); }
});

test("kunci token tampil sebagai notifikasi permanen dengan penyebabnya di daftar peserta dan admin", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const client = loginTestDatabase(); await client.connect(); await resetLoginGlobal(client);
  const f = await seedLoginFixture(client);
  const context = await browser.newContext({ baseURL: "http://127.0.0.1:3100" }); const participant = await context.newPage();
  try {
    await loginParticipant(participant, f.username, f.passwordA);
    await setTokenLock(client, f.identityA);
    await participant.reload();
    const banner = participant.getByRole("alert").filter({ hasText: "Token sementara terkunci" });
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Lima kali kode token salah berturut-turut.");
    await expect(banner).toContainText(/Coba lagi dalam \d+:\d{2}/);

    await loginAsAdmin(page); await openAccount(page, f.periodA);
    const row = accountRow(page, f.studentAName);
    await expect(page.getByRole("alert").filter({ hasText: "1 akun sedang terkunci" })).toContainText("kunci token: lima kali kode token salah");
    await expect(row).toContainText("Token terkunci");
    await expect(row).toContainText("Token terkunci hingga");

    // Reset login membuka kunci token juga; banner peserta hilang setelah dimuat ulang.
    await row.getByRole("button", { name: /^Reset login / }).click();
    await page.getByRole("dialog", { name: "Reset login peserta?" }).getByRole("button", { name: "Reset login", exact: true }).click();
    await expect(row).not.toContainText("Token terkunci");
    await expect(page.getByRole("alert").filter({ hasText: "akun sedang terkunci" })).toHaveCount(0);
    expect((await loginRow(client, f)).locked).toBe(false);
    await participant.reload();
    await expect(participant.getByRole("alert").filter({ hasText: "Token sementara terkunci" })).toHaveCount(0);
  } finally { await cleanupLoginFixture(client, f); await client.end(); await context.close(); }
});

test("kunci token yang sudah dibuka pengawas hilang dari notifikasi peserta setelah muat ulang", async ({ page }) => {
  test.setTimeout(90_000);
  const client = loginTestDatabase(); await client.connect(); await resetLoginGlobal(client);
  const f = await seedLoginFixture(client);
  try {
    await loginParticipant(page, f.username, f.passwordA);
    await client.query("INSERT INTO exam_start_token_attempts(participant_identity_id) VALUES($1::bigint) ON CONFLICT DO NOTHING", [f.identityA]);
    await client.query("UPDATE exam_start_token_attempts SET failed_attempts=5, locked_until=clock_timestamp()+interval '10 minutes' WHERE participant_identity_id=$1::bigint", [f.identityA]);
    await page.reload();
    await expect(page.getByRole("alert").filter({ hasText: "Token sementara terkunci" })).toBeVisible();
    // Simulasi reset login oleh pengawas: kunci token dibuka di server, notifikasi tersimpan di browser.
    await client.query("UPDATE exam_start_token_attempts SET failed_attempts=0, locked_until=NULL WHERE participant_identity_id=$1::bigint", [f.identityA]);
    await page.reload();
    // Penanda selesai: pemeriksaan ulang ke server menghapus data kunci tersimpan.
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem("nusacbt.peserta.token-lock"))).toBeNull();
    await expect(page.getByRole("alert").filter({ hasText: "Token sementara terkunci" })).toHaveCount(0);
  } finally {
    await cleanupLoginFixture(client, f, []); await client.end();
  }
});
