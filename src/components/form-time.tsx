"use client";

import { useState, type ChangeEvent } from "react";
import { Clock } from "lucide-react";
import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

// Input jam shadcn: bisa diketik langsung (HH:MM) atau dipilih lewat pemilih jam (Popover, kolom Jam dan Menit).
// Nilai tetap HH:MM seperti input native. Input tersembunyi menyimpan nilai untuk form, sehingga name tetap terkirim.
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const LOOSE = /^(\d{1,2}):(\d{2})$/;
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
  // Teks yang sedang diketik. Null berarti tidak sedang diedit, jadi yang tampil adalah nilai terkini.
  const [draft, setDraft] = useState<string | null>(null);
  const current = value ?? inner;
  const valid = TIME.test(current);
  const [hour, minute] = valid ? current.split(":") : ["", ""];
  const shown = draft ?? current;

  function commit(next: string) {
    if (value === undefined) setInner(next);
    onChange?.({ target: { value: next, name: name ?? "" }, currentTarget: { value: next, name: name ?? "" } } as unknown as ChangeEvent<HTMLInputElement>);
  }

  function pick(nextHour: string, nextMinute: string) {
    setDraft(null);
    commit(`${nextHour}:${nextMinute}`);
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.value.slice(0, 5);
    setDraft(next);
    if (TIME.test(next)) {
      setDraft(null);
      commit(next);
    }
  }

  // Saat keluar dari kolom: "8:00" dilengkapi menjadi "08:00". Teks yang tidak valid dikembalikan ke nilai terakhir.
  function handleBlur() {
    if (draft !== null) {
      const loose = LOOSE.exec(draft);
      const padded = loose ? `${loose[1].padStart(2, "0")}:${loose[2]}` : "";
      if (TIME.test(padded)) commit(padded);
    }
    setDraft(null);
  }

  return (
    <div className={cn("relative", className)}>
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="HH:MM"
        maxLength={5}
        value={shown}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={shown !== "" && !TIME.test(shown) && draft !== null ? true : undefined}
        onChange={handleChange}
        onBlur={handleBlur}
        className="h-9 w-full rounded-lg px-3 pr-9 text-sm tabular-nums"
      />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={disabled}
            aria-label="Buka pemilih jam"
            className="absolute top-1/2 right-1 -translate-y-1/2 rounded-md text-muted-foreground"
          >
            <Clock className="size-4" aria-hidden="true" />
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
      <span className="px-1 pb-1 text-xs font-medium text-muted-foreground">{label}</span>
      <div className="h-40 w-14 space-y-0.5 overflow-y-auto pr-1" role="listbox" aria-label={label}>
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
                "block w-full rounded-md px-1.5 py-0.5 text-center text-sm tabular-nums transition-colors hover:bg-accent hover:text-accent-foreground",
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
