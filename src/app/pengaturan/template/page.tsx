import { CircleAlert } from "lucide-react";

import { TemplateManager } from "@/app/pengaturan/template/template-manager";
import { AccessDenied } from "@/components/access-denied";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { requireAdminAccess } from "@/lib/admin-auth";
import { listTemplateVersions, type TemplateVersion } from "@/lib/template-library-service";

export const metadata = { title: "Template Soal & Peserta" };
export const dynamic = "force-dynamic";

export default async function TemplatePage() {
  const { allowed } = await requireAdminAccess("templates.manage");
  if (!allowed) {
    return <AccessDenied section="Pengaturan" title="Template Soal & Peserta" />;
  }

  let soal: TemplateVersion[] = [];
  let peserta: TemplateVersion[] = [];
  let loadError = false;
  try {
    [soal, peserta] = await Promise.all([listTemplateVersions("soal"), listTemplateVersions("peserta")]);
  } catch {
    loadError = true;
  }

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 py-8 sm:px-7 lg:px-9">
      <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Pengaturan</p>
      <h1 className="mt-2 text-[29px] font-bold tracking-tight">Template Soal & Peserta</h1>
      <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
        Template adalah file contoh yang diunduh dari menu impor. Setiap jenis bisa punya beberapa versi, tetapi hanya satu versi
        yang aktif dan dipakai oleh tautan unduh. Versi lama tetap tersimpan dan bisa diaktifkan kembali.
      </p>
      {loadError ? (
        <Alert variant="destructive" role="alert" className="mt-6 max-w-2xl">
          <CircleAlert className="size-4" />
          <AlertTitle>Daftar template belum dapat dimuat</AlertTitle>
          <AlertDescription>
            Pastikan PostgreSQL berjalan dan migrasi <code>035_template_library.sql</code> telah diterapkan.
          </AlertDescription>
        </Alert>
      ) : (
        <TemplateManager soal={soal} peserta={peserta} />
      )}
    </div>
  );
}
