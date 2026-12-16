"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { resetLogin } from "@/app/data-peserta/akun/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Reset login: mengakhiri sesi, membuka kunci login dan kunci token. Sandi tidak diubah.
// Aksi yang sama dengan Akun Peserta, dengan izin participant_accounts.manage di server.
export function ParticipantResetLoginButton({
  identityId,
  periodId,
  identityRevision,
  participantName,
  participantNumber,
}: {
  identityId: string;
  periodId: string;
  identityRevision: string;
  participantName: string;
  participantNumber: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function close() {
    if (!pending) {
      setOpen(false);
      setError("");
    }
  }

  function confirm() {
    const form = new FormData();
    form.set("identityId", identityId);
    form.set("periodId", periodId);
    form.set("identityRevision", identityRevision);
    setError("");
    startTransition(async () => {
      try {
        const result = await resetLogin(form);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setOpen(false);
        toast.success(result.message);
        router.refresh();
      } catch {
        setError("Hasil reset login belum dapat dipastikan. Muat ulang halaman, lalu periksa kembali.");
      }
    });
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="h-7 rounded-lg px-2.5 text-[11px]" onClick={() => setOpen(true)}>
        <RotateCcw className="size-3" /> Reset login
      </Button>
      <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reset login peserta?</DialogTitle>
            <DialogDescription>
              <strong className="text-foreground">{participantName}</strong> ({participantNumber}). Sesi peserta diakhiri, kunci login dan kunci token dibuka.
              Sandi tidak diubah. Peserta login lagi dengan sandi yang sama.
            </DialogDescription>
          </DialogHeader>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={close}>Batal</Button>
            <Button type="button" disabled={pending} onClick={confirm}>Reset login</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
