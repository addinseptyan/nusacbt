"use client";

import { useActionState, useState } from "react";
import { ArrowRight, Eye, EyeOff, Info } from "lucide-react";

import { loginAction } from "@/app/login/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, { error: "" });
  const [visible, setVisible] = useState(false);

  return (
    <form action={action} className="mt-6 space-y-4">
      {state.error && (
        <Alert variant="destructive" role="alert">
          <Info className="size-4" />
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      <div className="space-y-2">
        <label htmlFor="username" className="text-sm font-semibold">Username admin</label>
        <Input id="username" name="username" autoComplete="username" maxLength={64} required placeholder="Masukkan username" className="h-11 rounded-xl" />
      </div>
      <div className="space-y-2">
        <label htmlFor="password" className="text-sm font-semibold">Kata sandi</label>
        <div className="relative">
          <Input id="password" name="password" type={visible ? "text" : "password"} autoComplete="current-password" maxLength={128} required placeholder="Masukkan kata sandi" className="h-11 rounded-xl pr-12" />
          <button type="button" aria-label={visible ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"} aria-pressed={visible} onClick={() => setVisible(!visible)}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-xl focus-visible:ring-2 focus-visible:outline-none">
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
      </div>
      <Button type="submit" disabled={pending} className="h-11 w-full rounded-xl font-semibold">
        {pending ? "Memeriksa akun..." : "Masuk ke panel admin"}
        {!pending && <ArrowRight className="size-4" />}
      </Button>
      <p className="text-center text-xs leading-5 text-muted-foreground">Setelah lima kali gagal, akun dikunci sementara selama 15 menit.</p>
    </form>
  );
}
