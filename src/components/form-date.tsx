"use client";

import { useState, type ChangeEvent } from "react";
import { CalendarDays } from "lucide-react";
import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

// Pemilih tanggal shadcn (Popover + Calendar) dengan nilai yyyy-mm-dd seperti input native.
// Input tersembunyi menyimpan nilai untuk form, sehingga name tetap terkirim.
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIso(value: string | undefined): Date | undefined {
  const m = value ? ISO.exec(value) : null;
  if (!m) return undefined;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function toIso(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function label(date: Date, short = false) {
  return date.toLocaleDateString("id-ID", { day: "numeric", month: short ? "short" : "long", year: "numeric" });
}

export function FormDate({
  id,
  name,
  value,
  defaultValue,
  onChange,
  min,
  max,
  disabled,
  required,
  className,
  shortLabel = false,
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
}: {
  id?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  required?: boolean;
  shortLabel?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const [inner, setInner] = useState(defaultValue ?? "");
  const [open, setOpen] = useState(false);
  const current = value ?? inner;
  const selected = parseIso(current);

  function commit(next: string) {
    if (value === undefined) setInner(next);
    const target = { value: next, name: name ?? "" };
    onChange?.({ target, currentTarget: target } as unknown as ChangeEvent<HTMLInputElement>);
  }

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            disabled={disabled}
            aria-required={required || undefined}
            aria-label={ariaLabel}
            aria-invalid={ariaInvalid || undefined}
            aria-describedby={ariaDescribedBy}
            className={cn("h-10 w-full min-w-0 justify-start rounded-lg bg-background px-3 text-left text-sm font-normal", !selected && "text-muted-foreground", className)}
          >
            <CalendarDays className="size-4 opacity-70" aria-hidden="true" />
            {selected ? label(selected, shortLabel) : "Pilih tanggal"}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={selected}
            defaultMonth={selected}
            startMonth={parseIso(min)}
            endMonth={parseIso(max)}
            onSelect={(date) => {
              if (!date) return;
              commit(toIso(date));
              setOpen(false);
            }}
          />
          {current && (
            <div className="border-t p-2">
              <Button type="button" variant="ghost" size="sm" className="w-full rounded-lg" onClick={() => { commit(""); setOpen(false); }}>
                Kosongkan
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
      {name && <input type="hidden" name={name} value={current} disabled={disabled} />}
    </>
  );
}
