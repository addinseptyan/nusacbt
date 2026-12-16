import path from "node:path";

import { expect, test, type Page } from "@playwright/test";
import pg from "pg";

import { postgresConfig } from "../../src/lib/postgres-config.mjs";
import { loginAsAdmin } from "./helpers";

function testDatabase() {
  if (process.env.PGDATABASE !== "nusacbt_test") {
    throw new Error("Tes yang mengubah database hanya boleh memakai PGDATABASE=nusacbt_test.");
  }
  return new pg.Client(postgresConfig());
}

// Membersihkan data contoh lewat Reset Database (Mode Dev), sama seperti alur superadmin.
async function resetDevDatabase(page: Page) {
  await page.goto("/pengaturan/aplikasi");
  await page.getByRole("button", { name: "Reset Database" }).click();
  const dialog = page.getByRole("dialog", { name: "Konfirmasi Reset Database" });
  await dialog.getByRole("checkbox").check();
  await dialog.getByLabel(/Ketik RESET DATABASE/).fill("RESET DATABASE");
  await dialog.getByRole("button", { name: "Ya, reset database sekarang" }).click();
  await expect(dialog).toBeHidden({ timeout: 60_000 });
}

test.describe.configure({ mode: "serial" });

test("Mode Dev: Isi data contoh membuat 120 peserta dan dashboard menampilkan pie chart status", async ({ page }) => {
  test.setTimeout(420_000);
  const client = testDatabase();
  await client.connect();
  try {
    const before = await client.query("SELECT count(*)::int AS n FROM participant_identities WHERE participant_number LIKE 'CTH-%'");
    expect(before.rows[0].n).toBe(0);
    await client.query("UPDATE app_settings SET app_mode = 'dev', revision = revision + 1 WHERE id = 1");

    try {
      await loginAsAdmin(page);
      await page.goto("/pengaturan/aplikasi");
      await expect(page.getByTestId("dev-sample-data-panel")).toBeVisible();
      await page.getByRole("button", { name: "Isi data contoh" }).click();
      await expect(page.getByText(/Data contoh dibuat: 120 peserta/)).toBeVisible({ timeout: 240_000 });

      const counts = await client.query(
        "SELECT count(*)::int AS total, count(*) FILTER (WHERE last_login_at IS NOT NULL)::int AS logged FROM participant_identities WHERE participant_number LIKE 'CTH-%'",
      );
      expect(counts.rows[0]).toEqual({ total: 120, logged: 100 });

      // Tes berlangsung memiliki percobaan aktif, dan satu token aktif tersimpan.
      const working = await client.query(
        "SELECT count(*)::int AS n FROM exam_attempts WHERE participant_number_snapshot LIKE 'CTH-%' AND completed_at IS NULL AND deadline > clock_timestamp()",
      );
      expect(working.rows[0].n).toBe(40);

      await page.goto("/");
      await expect(page.getByText("Status peserta", { exact: true })).toBeVisible();
      await expect(page.getByRole("img", { name: /Login peserta: Sudah login 100 \(83\.3%\), Belum login 20 \(16\.7%\)/ })).toBeVisible();
      await expect(
        page.getByRole("img", { name: /Pengerjaan tes: Belum mulai 20 \(16\.7%\), Sedang mengerjakan 40 \(33\.3%\), Selesai 60 \(50%\)/ }),
      ).toBeVisible();

      // Dua tes berlangsung bersamaan. Urutan saat ujian: status peserta, token live, lalu monitoring.
      const monitoringRows = page.getByTestId("dashboard-monitoring-row");
      await expect(monitoringRows.getByText("Berlangsung", { exact: true })).toHaveCount(2);
      const order = await page.evaluate(() => {
        const top = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().top ?? -1;
        return {
          status: top('div[role="img"][aria-label^="Login peserta:"]'),
          tokens: top('table[aria-label="Tabel token live"]'),
          monitoring: top('table[aria-label="Monitoring pelaksanaan tes"]'),
        };
      });
      expect(order.status).toBeGreaterThan(0);
      expect(order.status).toBeLessThan(order.tokens);
      expect(order.tokens).toBeLessThan(order.monitoring);

      // Cari titik nyata di dalam irisan (bukan pusat kotak pembatas, yang bisa jatuh di lubang donat atau irisan lain).
      const sliceCenter = (title: string, label: string) =>
        page.evaluate(({ title, label }) => {
          const figure = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="dashboard-pie"]')).find((f) => f.textContent?.includes(title));
          const slice = figure?.querySelector<SVGPathElement>(`[data-testid="pie-slice"][data-label="${label}"]`);
          if (!slice) return null;
          const box = slice.getBoundingClientRect();
          for (let x = box.left; x <= box.right; x += 2) {
            for (let y = box.top; y <= box.bottom; y += 2) {
              if (document.elementFromPoint(x, y) === slice) return { x: x + 1, y: y + 1 };
            }
          }
          return null;
        }, { title, label });

      // Hover pada irisan memperbesarnya dan menampilkan nilainya di tengah grafik.
      const loginPie = page.locator('[data-testid="dashboard-pie"]').filter({ hasText: "Login peserta" });
      await loginPie.scrollIntoViewIfNeeded();
      await expect(loginPie.locator('[data-testid="pie-slice"]')).toHaveCount(2, { timeout: 20_000 });
      const hitSudah = await sliceCenter("Login peserta", "Sudah login");
      if (!hitSudah) throw new Error("Irisan Sudah login tidak ditemukan di layar.");
      await page.mouse.move(hitSudah.x, hitSudah.y);
      await expect(loginPie.locator(".recharts-tooltip-wrapper")).toContainText("100");
      await expect(loginPie.locator("text", { hasText: "Sudah login" }).last()).toBeVisible();
      await page.mouse.move(0, 0);

      // Klik irisan membuka halaman detail sesuai irisan itu.
      const hitBelum = await sliceCenter("Login peserta", "Belum login");
      if (!hitBelum) throw new Error("Irisan Belum login tidak ditemukan di layar.");
      await page.mouse.click(hitBelum.x, hitBelum.y);
      await expect(page).toHaveURL(/\/data-peserta\/akun\/status-login\?filter=belum$/);
      await page.goto("/");
      await expect(loginPie).toBeVisible();

      // Tautan masuk ke halaman detail dari menu induknya, bukan dari URL manual.
      await page.goto("/data-peserta/akun");
      await page.getByRole("link", { name: "Status login peserta", exact: true }).click();
      await expect(page).toHaveURL(/\/data-peserta\/akun\/status-login$/);
      await page.getByRole("link", { name: /Kembali ke Akun Peserta/ }).click();
      await expect(page).toHaveURL(/\/data-peserta\/akun$/);
      await page.goto("/data-tes/monitoring");
      await page.getByRole("link", { name: "Detail pengerjaan tes", exact: true }).click();
      await expect(page).toHaveURL(/\/data-tes\/monitoring\/pengerjaan$/);

      // Halaman detail: daftar login dan pengerjaan sesuai angka pie chart.
      await page.goto("/data-peserta/akun/status-login?filter=belum");
      await expect(page.getByTestId("login-status-row")).toHaveCount(20);
      await page.goto("/data-peserta/akun/status-login?filter=sudah");
      await expect(page.getByTestId("login-status-row")).toHaveCount(100);

      await page.goto("/data-tes/monitoring/pengerjaan?filter=mengerjakan");
      await expect(page.getByTestId("work-status-row")).toHaveCount(40);
      const firstRunning = page.getByTestId("work-status-row").filter({ hasText: "CTH-0001" });
      await expect(firstRunning.getByText("Contoh Matematika Berlangsung", { exact: true })).toBeVisible();
      const secondRunning = page.getByTestId("work-status-row").filter({ hasText: "CTH-0021" });
      await expect(secondRunning.getByText("Contoh IPS Berlangsung", { exact: true })).toBeVisible();
      await page.goto("/data-tes/monitoring/pengerjaan?filter=selesai");
      await expect(page.getByTestId("work-status-row")).toHaveCount(60);

      // Reset login dari halaman detail: sesi diakhiri, sandi tidak berubah.
      await page.goto("/data-tes/monitoring/pengerjaan?filter=mengerjakan");
      await page.getByTestId("work-status-row").filter({ hasText: "CTH-0001" }).getByRole("button", { name: "Reset login" }).click();
      const resetDialog = page.getByRole("dialog", { name: "Reset login peserta?" });
      await resetDialog.getByRole("button", { name: "Reset login" }).click();
      await expect(page.getByText("Login di-reset: sesi diakhiri dan kunci login serta token dibuka. Sandi tidak diubah.")).toBeVisible();
      await page.goto("/");

      // Pembaruan otomatis: login baru terlihat di pie chart tanpa memuat ulang halaman.
      await client.query("UPDATE participant_identities SET last_login_at = clock_timestamp() WHERE participant_number = 'CTH-0101'");
      await expect(
        page.locator('div[role="img"][aria-label^="Login peserta: Sudah login 101 ("]'),
      ).toBeVisible({ timeout: 40_000 });
    } finally {
      await resetDevDatabase(page);
    }

    // Reset menghapus data contoh dan mengembalikan mode production.
    const after = await client.query("SELECT count(*)::int AS n FROM participant_identities WHERE participant_number LIKE 'CTH-%'");
    expect(after.rows[0].n).toBe(0);
    expect((await client.query("SELECT app_mode FROM app_settings WHERE id = 1")).rows[0].app_mode).toBe("production");
  } finally {
    await client.end();
  }
});

test("Template: unggah versi baru, aktifkan versi lama, dan unduhan memakai versi aktif", async ({ page }) => {
  test.setTimeout(180_000);
  const client = testDatabase();
  await client.connect();
  try {
    await client.query("DELETE FROM template_files");
    await loginAsAdmin(page);
    await page.goto("/pengaturan/template");
    await expect(page.getByRole("heading", { name: "Template Soal & Peserta" })).toBeVisible();
    // Versi 1 bawaan dibuat otomatis dan langsung aktif.
    await expect(page.getByRole("cell", { name: "v1", exact: true }).first()).toBeVisible();

    // Unggah versi 2 dan langsung dijadikan aktif.
    await page.getByRole("button", { name: "Unggah versi baru" }).first().click();
    let dialog = page.getByRole("dialog");
    await dialog.locator('input[name="file"]').setInputFiles(path.join(process.cwd(), "public/templates/template-soal-nusacbt.docx"));
    await dialog.locator('input[name="note"]').fill("Uji unggah e2e");
    await dialog.getByRole("button", { name: "Unggah", exact: true }).click();
    await expect(page.getByText("Versi 2 diunggah dan dijadikan versi aktif.")).toBeVisible();
    let active = await client.query("SELECT version_no FROM template_files WHERE kind = 'soal' AND is_active");
    expect(active.rows).toEqual([{ version_no: 2 }]);

    // Aktifkan kembali versi 1.
    const row1 = page.getByRole("row").filter({ has: page.getByRole("cell", { name: "v1", exact: true }) });
    await row1.getByRole("button", { name: "Jadikan aktif" }).click();
    await expect(page.getByText("Versi 1 dijadikan versi aktif.")).toBeVisible();
    active = await client.query("SELECT version_no FROM template_files WHERE kind = 'soal' AND is_active");
    expect(active.rows).toEqual([{ version_no: 1 }]);

    // Tautan unduh publik mengirim versi yang aktif (versi 1, nama file bawaan).
    const download = await page.request.get("/api/templates/soal");
    expect(download.status()).toBe(200);
    expect(download.headers()["content-disposition"]).toContain("template-soal-nusacbt.docx");

    // Berkas yang bukan DOCX ditolak dan tidak mengubah versi aktif.
    await page.getByRole("button", { name: "Unggah versi baru" }).first().click();
    dialog = page.getByRole("dialog");
    await dialog.locator('input[name="file"]').setInputFiles({
      name: "rusak.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: Buffer.from("bukan dokumen"),
    });
    await dialog.getByRole("button", { name: "Unggah", exact: true }).click();
    await expect(page.getByText("File bukan dokumen DOCX yang valid.")).toBeVisible();
    await page.keyboard.press("Escape");
    const total = await client.query("SELECT count(*)::int AS n FROM template_files WHERE kind = 'soal'");
    expect(total.rows[0].n).toBe(2);
  } finally {
    await client.query("DELETE FROM template_files");
    await client.end();
  }
});
