"use client";

import { useMemo } from "react";
import { SearchableCombobox, type ComboboxOption } from "@/components/searchable-combobox";

export function MatrixTestFilter({
  tests,
  value,
  onChange,
  unknownTestId,
}: {
  tests: Array<{ id: string; name: string; period: string; tags: string[] }>;
  value: string;
  onChange: (id: string) => void;
  unknownTestId: string | null;
}) {

  const options = useMemo<ComboboxOption[]>(() => {
    const items: ComboboxOption[] = tests.map((t) => ({
      value: t.id,
      label: t.name,
      subtitle: t.period,
      tags: t.tags,
      keywords: t.id,
    }));
    if (unknownTestId) {
      items.unshift({ value: unknownTestId, label: "Tes tidak ditemukan" });
    }
    return items;
  }, [tests, unknownTestId]);

  return (
    <div>
      <label htmlFor="matrix-test" className="mb-1 block text-xs font-semibold">
        Tes
      </label>
      <SearchableCombobox
        id="matrix-test"
        name="tes"
        options={options}
        value={value}
        onChange={onChange}
        placeholder="Semua tes"
        searchPlaceholder="Cari nama tes, tag, atau periode (multi kata)..."
        emptyOptionLabel="Semua tes"
        ariaLabel="Tes"
      />
    </div>
  );
}
