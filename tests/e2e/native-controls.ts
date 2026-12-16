import { expect, type Locator } from "@playwright/test";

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
