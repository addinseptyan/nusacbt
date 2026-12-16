"use client";

import { Label } from "@/components/ui/label";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type PreviewSheet = { name: string; columns: string[]; rows: string[][]; totalRows: number };

/**
 * Tombol ekspor Excel dengan pratinjau dan nama file. Tanpa JavaScript, link tetap
 * mengunduh langsung dengan nama default.
 */
export function ExcelExportDialog({
  label,
  previewUrl,
  downloadUrl,
  defaultName,
  size = "default",
}: {
  label: string;
  previewUrl: string;
  downloadUrl: string;
  defaultName: string;
  size?: "default" | "sm";
}) {
  const [open, setOpen] = useState(false);
  const [sheets, setSheets] = useState<PreviewSheet[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [name, setName] = useState(defaultName);

  useEffect(() => {
    if (!open || sheets) return;
    let cancelled = false;
    fetch(previewUrl, { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error((await response.text()) || "Pratinjau belum dapat dimuat.");
        return (await response.json()) as { sheets: PreviewSheet[] };
      })
      .then((body) => { if (!cancelled) { setError(null); setSheets(body.sheets); } })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Pratinjau belum dapat dimuat.");
      });
    return () => { cancelled = true; };
  }, [open, previewUrl, sheets]);

  function download() {
    const url = new URL(downloadUrl, window.location.origin);
    url.searchParams.set("nama", name.trim() || defaultName);
    const anchor = document.createElement("a");
    anchor.href = url.toString();
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setOpen(false);
  }

  const current = sheets?.[active];

  return <>
    <Button asChild size={size}>
      <a href={downloadUrl} onClick={(event) => { event.preventDefault(); setOpen(true); }}>
        <Download className="size-4" /> {label}
      </a>
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-4 sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Pratinjau ekspor Excel</DialogTitle>
          <DialogDescription>Periksa isi sebelum mengunduh. Pratinjau menampilkan 10 baris pertama tiap sheet.</DialogDescription>
        </DialogHeader>

        <div>
          <Label htmlFor="export-file-name" className="mb-1 block text-xs font-semibold">Nama file</Label>
          <div className="flex items-center gap-2">
            <Input id="export-file-name" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} className="min-w-0 flex-1" />
            <span className="shrink-0 text-sm text-muted-foreground">.xlsx</span>
          </div>
        </div>

        {error ? (
          <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>
        ) : !sheets || !current ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Memuat pratinjau…</p>
        ) : (
          <>
            <div role="tablist" aria-label="Sheet" className="flex flex-wrap gap-1.5">
              {sheets.map((sheet, index) => (
                <button
                  key={sheet.name}
                  type="button"
                  role="tab"
                  aria-selected={index === active}
                  onClick={() => setActive(index)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-semibold",
                    index === active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {sheet.name} <span className="font-normal opacity-80">· {sheet.totalRows}</span>
                </button>
              ))}
            </div>
            <div className="min-h-0 overflow-auto rounded-lg border">
              <table className="w-full min-w-max border-collapse text-xs">
                <thead className="sticky top-0 bg-muted">
                  <tr>
                    {current.columns.map((column, index) => (
                      <th key={`${index}-${column}`} className="whitespace-pre-line border-b px-3 py-2 text-left font-semibold">{column}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {current.rows.length === 0 ? (
                    <tr><td colSpan={Math.max(current.columns.length, 1)} className="px-3 py-6 text-center text-muted-foreground">Belum ada baris.</td></tr>
                  ) : current.rows.map((row, rowIndex) => (
                    <tr key={rowIndex} className="border-b last:border-0">
                      {row.map((cell, cellIndex) => (
                        <td key={cellIndex} className="whitespace-pre-line px-3 py-1.5 align-top">{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {current.totalRows > current.rows.length && (
              <p className="text-xs text-muted-foreground">Menampilkan {current.rows.length} dari {current.totalRows} baris. File Excel berisi seluruh baris.</p>
            )}
          </>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Batal</Button>
          <Button type="button" onClick={download} disabled={!sheets || Boolean(error)}>
            <Download className="size-4" /> Unduh
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
