"use client";

import { Children, isValidElement, useState, type ChangeEvent, type ReactNode } from "react";
import { cn } from "cn";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// Komponen Select shadcn (Radix) tidak mengirim nilai lewat form GET/POST.
// Nilai dikirim lewat <input type="hidden">. Opsi dengan value "" dipetakan ke sentinel
// karena Radix tidak menerima SelectItem bernilai kosong.
const EMPTY = "__empty__";

export type FormSelectOption = { value: string; label: string; disabled?: boolean };

function nodeText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return nodeText(node.props.children);
  return "";
}

// Menerima <option> sebagai children agar pemanggil tetap menulis markup native.
function optionsFromChildren(children: ReactNode): FormSelectOption[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<{ value?: string | number; children?: ReactNode; disabled?: boolean }>(child) || child.type !== "option") return [];
    const label = nodeText(child.props.children);
    const value = child.props.value !== undefined ? String(child.props.value) : label;
    return [{ value, label, disabled: child.props.disabled }];
  });
}

export function FormSelect({
  id,
  name,
  options: optionsProp,
  children,
  value,
  defaultValue,
  onValueChange,
  onChange,
  placeholder,
  disabled,
  required,
  className,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
}: {
  id?: string;
  name?: string;
  options?: FormSelectOption[];
  children?: ReactNode;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
}) {
  const options = optionsProp ?? optionsFromChildren(children);
  // Perilaku native: tanpa defaultValue, opsi pertama terpilih.
  const [inner, setInner] = useState(() => defaultValue ?? options[0]?.value ?? "");
  const current = value ?? inner;
  const hasEmpty = options.some((o) => o.value === "");
  const shown = current === "" && hasEmpty ? EMPTY : current;

  return (
    <>
      <Select
        value={shown}
        disabled={disabled}
        onValueChange={(next) => {
          const real = next === EMPTY ? "" : next;
          if (value === undefined) setInner(real);
          onValueChange?.(real);
          onChange?.({ target: { value: real, name: name ?? "" }, currentTarget: { value: real, name: name ?? "" } } as unknown as ChangeEvent<HTMLSelectElement>);
        }}
      >
        <SelectTrigger
          id={id}
          aria-label={ariaLabel}
          aria-describedby={ariaDescribedBy}
          aria-required={required || undefined}
          data-value={current}
          className={cn("h-10 w-full min-w-0 rounded-lg bg-background px-3 text-sm data-[size=default]:h-10", className)}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value || EMPTY} value={o.value === "" ? EMPTY : o.value} disabled={o.disabled} data-value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {name && <input type="hidden" name={name} value={current} disabled={disabled} />}
    </>
  );
}
