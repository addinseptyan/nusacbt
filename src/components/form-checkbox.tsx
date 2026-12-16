"use client";

import type { ChangeEvent, ComponentProps } from "react";

import { Checkbox } from "@/components/ui/checkbox";

type CheckboxProps = ComponentProps<typeof Checkbox>;

// Pembungkus Checkbox shadcn (Radix) dengan API gaya native:
// onChange menerima event dengan target.checked, sehingga pemanggil tidak perlu diubah.
// Radix menulis input tersembunyi bila berada di dalam form, jadi name dan value tetap terkirim.
export function FormCheckbox({
  onChange,
  onCheckedChange,
  name,
  value,
  ...props
}: Omit<CheckboxProps, "onChange"> & { onChange?: (event: ChangeEvent<HTMLInputElement>) => void }) {
  return (
    <Checkbox
      name={name}
      value={value}
      onCheckedChange={(next) => {
        const checked = next === true;
        onCheckedChange?.(checked);
        onChange?.({ target: { checked, value: String(value ?? "on"), name: name ?? "" }, currentTarget: { checked, value: String(value ?? "on"), name: name ?? "" } } as unknown as ChangeEvent<HTMLInputElement>);
      }}
      {...props}
    />
  );
}
