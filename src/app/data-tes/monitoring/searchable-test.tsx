"use client";

import { Label } from "@/components/ui/label";
import { useState } from "react";
import { ChevronsUpDown } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { matchesMultiKeyword } from "@/lib/topic-validation.mjs";
import type { MonitoringOption } from "./monitoring-data";

/** Combobox standar shadcn UI (Popover + Command) dengan pencarian multi-keyword dan tag tes. */
export function SearchableTest({ options, selectedId }: { options: MonitoringOption[]; selectedId: string | null }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(selectedId ?? "");

  const selected = options.find((t) => t.id === value) ?? null;
  const label = (t: MonitoringOption) => `${t.name} · ${t.period}${t.year ? ` · ${t.year}` : ""}`;
  const displayLabel = selected
    ? label(selected)
    : value
      ? `Tes tidak ditemukan [${value}]`
      : "Semua tes";

  return (
    <div className="min-w-0">
      <Label htmlFor="monitor-test" className="mb-1 block text-xs font-semibold">
        Nama tes
      </Label>
      <input type="hidden" name="tes" value={value} />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id="monitor-test"
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-label="Nama tes"
            className="h-10 w-full justify-between rounded-lg border-input bg-background px-3 text-sm font-normal hover:bg-background"
          >
            <span className={`truncate ${!selected && !value ? "text-muted-foreground" : "text-foreground"}`}>
              {displayLabel}
            </span>
            <ChevronsUpDown className="ml-2 size-4 shrink-0 text-muted-foreground opacity-70" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-[280px] p-0">
          <Command
            filter={(itemValue, search) => (matchesMultiKeyword(search, [itemValue]) ? 1 : 0)}
          >
            <CommandInput placeholder="Cari nama, tag, atau periode (multi kata)..." />
            <CommandList>
              <CommandEmpty>Tes tidak ditemukan.</CommandEmpty>
              <CommandGroup>
                <CommandItem
                  value="__all__ Semua tes"
                  data-checked={value === ""}
                  onSelect={() => {
                    setValue("");
                    setOpen(false);
                  }}
                >
                  <span className="truncate font-medium">Semua tes</span>
                </CommandItem>
                {options.map((t) => (
                  <CommandItem
                    key={t.id}
                    value={`${t.name} ${(t.tags ?? []).join(" ")} ${t.period} ${t.year ?? ""} ${t.id}`}
                    data-checked={value === t.id}
                    onSelect={() => {
                      setValue(t.id);
                      setOpen(false);
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{t.name}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {t.period}
                        {t.year ? ` · ${t.year}` : ""}
                      </span>
                      {(t.tags ?? []).length > 0 && (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {(t.tags ?? []).map((tag) => (
                            <Badge key={tag} variant="secondary" className="px-1.5 py-0 text-[10px]">
                              {tag}
                            </Badge>
                          ))}
                        </span>
                      )}
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
