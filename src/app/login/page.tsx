import { LockKeyhole, ShieldCheck } from "lucide-react";
import Link from "next/link";

import { LoginForm } from "@/app/login/login-form";
import { PreviewSessionSync } from "@/components/preview-session-sync";
import { ThemeToggle } from "@/components/theme-toggle";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { getPublicAppSettingsSafe } from "@/lib/app-settings-service";
import { isPreviewIframeAuthEnabled } from "@/lib/preview-session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Masuk Admin" };

type LoginPageProps = { searchParams: Promise<{ error?: string; sesi?: string }> };

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const previewAuth = isPreviewIframeAuthEnabled();
  const [params, branding] = await Promise.all([searchParams, getPublicAppSettingsSafe()]);
  return (
    <main className="relative flex min-h-svh items-center justify-center overflow-hidden bg-background px-4 py-6">
      {previewAuth && <PreviewSessionSync adminAction={{ type: "clear" }} />}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-linear-to-b from-accent/80 to-transparent dark:from-accent/30" />
      <div className="absolute right-4 top-4 z-10 sm:right-8 sm:top-6"><ThemeToggle /></div>
      <div className="relative w-full max-w-[420px]">
        <div className="flex flex-col items-center text-center">
          {branding.hasLogo ? (
            <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-border bg-white p-1 shadow-sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/branding/logo?v=${branding.revision}`} alt={`Logo ${branding.schoolName || branding.appName}`} className="size-full object-contain" />
            </span>
          ) : (
            <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary text-2xl font-extrabold tracking-[-0.06em] text-primary-foreground shadow-[0_7px_18px_rgba(20,138,104,0.19)]">N</span>
          )}
          <div className="mt-2.5 truncate text-lg font-bold tracking-tight">{branding.appName}</div>
          <div className="truncate text-xs text-muted-foreground">{branding.schoolName || branding.appDescription || "Panel ujian sekolah"}</div>
        </div>
        <Card className="mt-4 gap-0 rounded-2xl border border-border bg-card p-6 shadow-[0_12px_50px_rgba(15,45,30,0.07)]">
          <h1 className="flex items-center gap-2 text-[20px] font-bold tracking-tight"><LockKeyhole className="size-4.5 text-primary" /> Selamat datang kembali</h1>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">Masuk dengan akun admin yang dibuat saat penyiapan {branding.appName}.</p>
          {params.error === "database" && <Alert variant="destructive" className="mt-5" role="alert"><AlertDescription>Database tidak dapat dihubungi. Periksa koneksi dan pengaturan server.</AlertDescription></Alert>}
          {params.sesi === "pemulihan" && (
            <Alert className="mt-5" role="status">
              <AlertDescription>
                Pemulihan database selesai. Masuk kembali menggunakan akun admin yang terdapat pada cadangan tersebut.
              </AlertDescription>
            </Alert>
          )}
          <LoginForm />
        </Card>
        <div className="mt-4 flex items-center justify-center gap-1.5 text-center text-[11px] text-muted-foreground"><ShieldCheck className="size-3.5 shrink-0" /><span>Gunakan HTTPS tepercaya untuk menjaga kredensial di jaringan sekolah.</span></div>
        <p className="mt-2 text-center text-xs text-muted-foreground">Peserta ujian? <Link href="/peserta/login" className="font-semibold text-primary underline underline-offset-4">Masuk sebagai peserta</Link></p>
      </div>
    </main>
  );
}
