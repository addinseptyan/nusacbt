"use client";

import { useState, type ChangeEvent } from "react";
import { Clock } from "lucide-react";
import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

// Pemilih jam shadcn (Popover + dua kolom jam dan menit) dengan nilai HH:MM seperti input native.
// Input tersembunyi menyimpan nilai untuk form, sehingga name tetap terkirim.
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));

export function FormTime({
  id,
  name,
  value,
  defaultValue,
  onChange,
  disabled,
  className,
  "aria-label": ariaLabel,
}: {
  id?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}) {
  const [inner, setInner] = useState(defaultValue ?? "");
  const [open, setOpen] = useState(false);
  const current = value ?? inner;
  const valid = TIME.test(current);
  const [hour, minute] = valid ? current.split(":") : ["", ""];

  function commit(next: string) {
    if (value === undefined) setInner(next);
    onChange?.({ target: { value: next, name: name ?? "" }, currentTarget: { value: next, name: name ?? "" } } as unknown as ChangeEvent<HTMLInputElement>);
  }

  function pick(nextHour: string, nextMinute: string) {
    commit(`${nextHour}:${nextMinute}`);
  }

  return (
    <div className={cn("relative", className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            disabled={disabled}
            aria-label={ariaLabel}
            className="h-10 w-full justify-start gap-2 rounded-xl px-3 font-normal"
          >
            <Clock className="size-4 text-muted-foreground" aria-hidden="true" />
            <span className={cn(!valid && "text-muted-foreground")}>{valid ? current : "Pilih jam"}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-2">
          <div className="grid grid-cols-2 gap-2">
            <TimeColumn label="Jam" items={HOURS} selected={hour} onSelect={(h) => pick(h, minute || "00")} />
            <TimeColumn label="Menit" items={MINUTES} selected={minute} onSelect={(m) => pick(hour || "00", m)} />
          </div>
        </PopoverContent>
      </Popover>
      {name ? <input type="hidden" name={name} value={current} /> : null}
    </div>
  );
}

function TimeColumn({
  label,
  items,
  selected,
  onSelect,
}: {
  label: string;
  items: string[];
  selected: string;
  onSelect: (item: string) => void;
}) {
  return (
    <div className="flex flex-col">
      <span className="px-2 pb-1 text-xs font-semibold text-muted-foreground">{label}</span>
      <div className="h-56 w-16 space-y-0.5 overflow-y-auto pr-1" role="listbox" aria-label={label}>
        {items.map((item) => {
          const isSelected = item === selected;
          return (
            <button
              key={item}
              type="button"
              role="option"
              aria-selected={isSelected}
              ref={(el) => {
                if (el && isSelected) el.scrollIntoView({ block: "center" });
              }}
              onClick={() => onSelect(item)}
              className={cn(
                "block w-full rounded-lg px-2 py-1 text-center text-sm tabular-nums transition-colors hover:bg-accent hover:text-accent-foreground",
                isSelected && "bg-accent font-semibold text-accent-foreground"
              )}
            >
              {item}
            </button>
          );
        })}
      </div>
    </div>
  );
}
