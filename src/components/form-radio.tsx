"use client";

import { useState, type ChangeEvent } from "react";

import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

// Pembungkus RadioGroup shadcn (Radix) dengan API gaya native input radio:
// onChange menerima event dengan target.checked/value, sehingga pemanggil tidak perlu diubah.
// Setiap FormRadio membentuk grup sendiri; name dikirim lewat input tersembunyi Radix saat terpilih.
export function FormRadio({
  id,
  name,
  value,
  checked,
  defaultChecked,
  onChange,
  disabled,
  required,
  className,
  "aria-label": ariaLabel,
}: {
  id?: string;
  name?: string;
  value?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  const itemValue = value ?? "on";
  const [inner, setInner] = useState(Boolean(defaultChecked));
  const isChecked = checked ?? inner;
  return (
    <RadioGroup
      name={name}
      required={required}
      disabled={disabled}
      value={isChecked ? itemValue : ""}
      onValueChange={(next) => {
        if (next !== itemValue) return;
        if (checked === undefined) setInner(true);
        const event = { target: { checked: true, value: itemValue, name: name ?? "" }, currentTarget: { checked: true, value: itemValue, name: name ?? "" } };
        onChange?.(event as unknown as ChangeEvent<HTMLInputElement>);
      }}
      className="contents"
    >
      <RadioGroupItem id={id} value={itemValue} aria-label={ariaLabel} className={className} />
    </RadioGroup>
  );
}
