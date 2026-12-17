import { expect, type Locator, type Page } from "@playwright/test";

// Select di aplikasi memakai shadcn Select (trigger role="combobox", opsi role="option").
// Trigger menyimpan nilai terpilih di atribut data-value.
export async function selectOption(trigger: Locator, option: string | { label: string }) {
  await trigger.click();
  const page = trigger.page();
  const item = typeof option === "string"
    ? page.locator(`[role="option"][data-value="${option.replace(/["\\]/g, "\\$&")}"]`)
    : page.getByRole("option", { name: option.label, exact: true });
  await item.click();
}

export async function expectSelectValue(trigger: Locator, value: string) {
  await expect(trigger).toHaveAttribute("data-value", value);
}

// Pilih nilai untuk kontrol apa pun: <select> native (selectOption) atau shadcn Select (klik trigger lalu opsi).
// Nilai kosong dipetakan ke sentinel "__empty__" seperti di FormSelect.
export async function choose(control: Locator, value: string) {
  const tag = await control.evaluate((el) => el.tagName.toLowerCase());
  if (tag === "select") {
    await control.selectOption(value);
    return;
  }
  await selectOption(control, value === "" ? "__empty__" : value);
}

// Asersi nilai untuk input, <select> native, atau shadcn Select (nilai ada di data-value).
export async function expectValue(control: Locator, value: string) {
  await control.waitFor({ state: "attached" });
  const kind = await control.evaluate((el) =>
    el.tagName === "BUTTON" && el.getAttribute("role") === "combobox" ? "combobox" : "value");
  if (kind === "combobox") {
    await expect(control).toHaveAttribute("data-value", value === "" ? /^(|__empty__)$/ : value);
  } else {
    await expect(control).toHaveValue(value);
  }
}

// Daftar teks opsi untuk <select> native atau shadcn Select (dibuka lalu ditutup).
export async function optionLabels(control: Locator): Promise<string[]> {
  const tag = await control.evaluate((el) => el.tagName.toLowerCase());
  if (tag === "select") return control.locator("option").allTextContents();
  await control.click();
  const page = control.page();
  const options = page.locator('[role="option"]');
  await options.first().waitFor();
  const labels = (await options.allTextContents()).map((t) => t.trim());
  await page.keyboard.press("Escape");
  return labels;
}

// Kontrol tanggal: <input type="date"> native (fill) atau FormDate shadcn (tombol popover kalender).
// Tombol FormDate menyimpan nilai yyyy-mm-dd di input hidden bersaudara bila ada atribut name.
const FORM_DATE_POPOVER = '[data-slot="popover-content"]:has([role="grid"])';

// Popover kalender/jam kadang tetap terbuka setelah memilih nilai di dialog pelaksanaan.
// Tunggu sebentar agar animasi tutup selesai; bila masih terbuka, Escape hanya menutup popover
// (dialog induk tidak ditutup karena popover adalah lapisan teratas).
async function closeIfStillOpen(page: Page, selector: string) {
  const popover = page.locator(selector);
  const closed = await popover.first().waitFor({ state: "detached", timeout: 1500 }).then(() => true, () => false);
  if (!closed) {
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
  }
}

export async function setDate(control: Locator, iso: string) {
  const tag = await control.evaluate((el) => el.tagName.toLowerCase());
  if (tag === "input") {
    await control.fill(iso);
    return;
  }
  const page = control.page();
  await control.click();
  const popover = page.locator(FORM_DATE_POPOVER).last();
  await popover.waitFor();
  if (iso === "") {
    await popover.getByRole("button", { name: "Kosongkan", exact: true }).click();
    await expect(page.locator(FORM_DATE_POPOVER)).toHaveCount(0);
    return;
  }
  const target = popover.locator(`[data-day="${iso}"] button`).first();
  const shownMonth = popover.locator("[data-day]:not([data-month])").first();
  const shownOf = async () => ((await shownMonth.getAttribute("data-day")) ?? "").slice(0, 7);
  // Lompat per tahun dengan Shift+PageUp/PageDown (react-day-picker), lalu sisanya per bulan lewat tombol.
  const [ty, tm] = iso.slice(0, 7).split("-").map(Number);
  const [sy, sm] = (await shownOf()).split("-").map(Number);
  const monthGap = (ty - sy) * 12 + (tm - sm);
  if (Math.abs(monthGap) >= 24) {
    const years = Math.trunc(monthGap / 12);
    const key = years > 0 ? "Shift+PageDown" : "Shift+PageUp";
    await popover.locator('[data-day] button[tabindex="0"]').first().focus();
    for (let i = 0; i < Math.abs(years); i += 1) await page.keyboard.press(key);
  }
  for (let step = 0; step < 1200; step += 1) {
    if ((await target.count()) > 0 && (await target.isVisible())) {
      await target.evaluate((el) => (el as HTMLElement).click());
      await closeIfStillOpen(page, FORM_DATE_POPOVER);
      return;
    }
    const shown = await shownOf();
    if (!shown) throw new Error(`Kalender tidak menampilkan bulan untuk ${iso}.`);
    const forward = iso.slice(0, 7) > shown;
    await popover.getByRole("button", { name: forward ? /next month|bulan seterusnya/i : /previous month|bulan sebelumnya/i }).evaluate((el) => (el as HTMLElement).click());
  }
  throw new Error(`Tanggal ${iso} tidak ditemukan di kalender.`);
}

// Asersi nilai tanggal: input native, atau FormDate (input hidden bila ada; jika tidak, teks tombol).
export async function expectDate(control: Locator, iso: string, options: { short?: boolean } = {}) {
  await control.waitFor({ state: "attached" });
  const tag = await control.evaluate((el) => el.tagName.toLowerCase());
  if (tag === "input") {
    await expect(control).toHaveValue(iso);
    return;
  }
  const hidden = control.locator('xpath=following-sibling::input[@type="hidden"][1]');
  if ((await hidden.count()) > 0) {
    await expect(hidden).toHaveValue(iso);
    return;
  }
  const text = await control.page().evaluate(({ iso, short }) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("id-ID", { day: "numeric", month: short ? "short" : "long", year: "numeric" });
  }, { iso, short: options.short ?? false });
  await expect(control).toContainText(text);
}

// Kontrol jam: <input type="time"> native (fill) atau FormTime shadcn (dua daftar Jam dan Menit).
export async function setTime(control: Locator, hhmm: string) {
  const tag = await control.evaluate((el) => el.tagName.toLowerCase());
  if (tag === "input") {
    await control.fill(hhmm);
    return;
  }
  const page = control.page();
  const [hour, minute] = hhmm.split(":");
  await control.click();
  const hours = page.getByRole("listbox", { name: "Jam", exact: true });
  await hours.waitFor();
  await hours.getByRole("option", { name: hour, exact: true }).click();
  await page.getByRole("listbox", { name: "Menit", exact: true }).getByRole("option", { name: minute, exact: true }).click();
  await closeIfStillOpen(page, '[role="listbox"][aria-label="Jam"]');
}

// Datetime lokal dipecah menjadi dua kontrol: tanggal "Tanggal mulai" dan jam "Waktu mulai".
export async function setDateTime(scope: Locator, value: string, labels: { date: string; time: string } = { date: "Tanggal mulai", time: "Waktu mulai" }) {
  const [date, time] = value.split("T");
  await setDate(scope.getByLabel(labels.date, { exact: true }), date);
  if (time) await setTime(scope.getByLabel(labels.time, { exact: true }), time.slice(0, 5));
}

// Baca nilai tanggal yyyy-mm-dd dari input native, input hidden FormDate, atau sel terpilih di kalender.
export async function readDate(control: Locator): Promise<string> {
  const tag = await control.evaluate((el) => el.tagName.toLowerCase());
  if (tag === "input") return control.inputValue();
  const hidden = control.locator('xpath=following-sibling::input[@type="hidden"][1]');
  if ((await hidden.count()) > 0) return hidden.inputValue();
  const page = control.page();
  await control.click();
  const popover = page.locator(FORM_DATE_POPOVER).last();
  await popover.waitFor();
  const value = (await popover.locator('[data-day][aria-selected="true"]').first().getAttribute("data-day")) ?? "";
  await page.keyboard.press("Escape");
  await expect(page.locator(FORM_DATE_POPOVER)).toHaveCount(0);
  return value;
}
