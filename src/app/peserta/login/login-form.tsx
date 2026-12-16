"use client";

import { useActionState, useState } from "react";
import { ArrowRight, CircleAlert, Eye, EyeOff } from "lucide-react";

import { checkParticipantLoginLock, participantLoginAction } from "@/app/peserta/login/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormSelect } from "@/components/form-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LockNotice, useLockCountdown } from "@/components/participant-lock-notice";
import type { ActiveLoginPeriod } from "@/lib/participant-auth";
import { LOGIN_LOCK_REASON } from "@/lib/participant-lock-format.mjs";

const LOCK_STORAGE_KEY = "nusacbt.peserta.login-lock";

export function ParticipantLoginForm({ activePeriods, available }: { activePeriods: ActiveLoginPeriod[]; available: boolean }) {
  const [state, action, pending] = useActionState(participantLoginAction, { error: "" });
  const [username, setUsername] = useState("");
  const [periodId, setPeriodId] = useState(() => (activePeriods.length === 1 ? activePeriods[0].id : ""));
  const [visible, setVisible] = useState(false);
  const enabled = activePeriods.length > 0;
  const multiPeriod = activePeriods.length > 1;
  const canLogin = available && enabled;
  // Hitung mundur dari server dipertahankan sampai habis, termasuk setelah halaman dimuat ulang.
  const lock = useLockCountdown(state.lockSeconds, LOGIN_LOCK_REASON, LOCK_STORAGE_KEY, state, { context: state.lockContext, verify: checkParticipantLoginLock });
  const remaining = lock.remaining;
  const locked = remaining > 0;

  return (
    <form action={action} className="mt-5 space-y-3.5">
      <LockNotice remaining={remaining} title="Login dikunci sementara" reason={lock.reason} hint="Jangan mencoba ulang sebelum waktu habis." />
      {/* Hasil percobaan terbaru selalu tampil; notifikasi kunci tersimpan hanya menggantikan pesan kunci. */}
      {state.error && (!locked || !state.lockSeconds) && <Alert variant="destructive" role="alert"><CircleAlert className="size-4" /><AlertDescription>{state.error}</AlertDescription></Alert>}
      {available && !enabled && <Alert role="status"><CircleAlert className="size-4" /><AlertDescription>Login peserta belum diaktifkan. Hubungi pengawas.</AlertDescription></Alert>}
      {multiPeriod && (
        <div className="space-y-1.5">
          <Label htmlFor="participant-period" className="text-sm font-semibold">Periode ujian</Label>
          <FormSelect
            id="participant-period"
            name="periodId"
            aria-label="Periode ujian"
            disabled={!canLogin || pending}
            value={periodId}
            onValueChange={setPeriodId}
            placeholder="Pilih periode ujian"
            options={activePeriods.map((period) => ({ value: period.id, label: period.name }))}
          />
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="participant-username" className="text-sm font-semibold">Username peserta</Label>
        <Input id="participant-username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={64} required disabled={!canLogin || pending}
          value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Masukkan username" className="h-10" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="participant-password" className="text-sm font-semibold">Kata sandi</Label>
        <div className="relative">
          <Input id="participant-password" name="password" type={visible ? "text" : "password"} autoComplete="current-password" maxLength={256} required disabled={!canLogin || pending}
            placeholder="Masukkan kata sandi" className="h-10 pr-11" />
          <Button variant="ghost" size="icon" type="button" aria-label={visible ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"} aria-pressed={visible} onClick={() => setVisible(!visible)}
            className="absolute inset-y-0 right-0 my-auto size-10 text-muted-foreground hover:text-foreground">
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </Button>
        </div>
      </div>
      <Button type="submit" disabled={!canLogin || pending} className="mt-1 h-10 w-full font-semibold">
        {pending ? "Memeriksa akun..." : "Masuk sebagai peserta"}{!pending && <ArrowRight className="size-4" />}
      </Button>
      <p className="text-center text-xs leading-5 text-muted-foreground">Setelah lima percobaan gagal, akses dikunci sementara selama 15 menit.</p>
    </form>
  );
}
