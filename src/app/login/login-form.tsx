"use client";

import { useActionState } from "react";
import { ArrowRight, Info } from "lucide-react";

import { loginAction } from "@/app/login/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, { error: "" });

  return (
    <form action={action} className="mt-5 space-y-3">
      {state.error && (
        <Alert variant="destructive" role="alert">
          <Info className="size-4" />
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="username" className="text-sm font-semibold">Username admin</Label>
        <Input id="username" name="username" autoComplete="username" maxLength={64} required placeholder="Masukkan username" className="h-10" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password" className="text-sm font-semibold">Kata sandi</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" maxLength={128} required placeholder="Masukkan kata sandi" className="h-10" />
      </div>
      <Button type="submit" disabled={pending} className="h-10 w-full font-semibold">
        {pending ? "Memeriksa akun..." : "Masuk ke panel admin"}
        {!pending && <ArrowRight className="size-4" />}
      </Button>
      <p className="text-center text-[11px] leading-5 text-muted-foreground">Setelah lima kali gagal, akun dikunci sementara selama 15 menit.</p>
    </form>
  );
}
