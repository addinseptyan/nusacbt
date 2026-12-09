"use server";

import { getAdminSessionSafe, PERMISSION_DENIED_MESSAGE } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { validDataId } from "@/lib/class-validation.mjs";
import { MAX_TEMPLATE_BYTES } from "@/lib/template-file-validation.mjs";
import {
  activateTemplateVersion,
  deleteTemplateVersion,
  parseTemplateKind,
  uploadTemplateVersion,
  type TemplateMutationResult,
} from "@/lib/template-library-service";

async function requireTemplateAdmin(): Promise<{ adminId: string } | TemplateMutationResult> {
  const admin = await getAdminSessionSafe();
  if (!admin) return { ok: false, error: "Sesi admin telah berakhir. Silakan masuk kembali.", sessionExpired: true };
  if (!adminHasPermission(admin, "templates.manage")) return { ok: false, error: PERMISSION_DENIED_MESSAGE };
  return { adminId: admin.id };
}

export async function uploadTemplateAction(formData: FormData): Promise<TemplateMutationResult> {
  const auth = await requireTemplateAdmin();
  if (!("adminId" in auth)) return auth;
  const kind = parseTemplateKind(formData.get("kind"));
  if (!kind) return { ok: false, error: "Jenis template tidak dikenal." };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Pilih file template terlebih dahulu." };
  if (file.size > MAX_TEMPLATE_BYTES) return { ok: false, error: "Ukuran file maksimal 5 MB." };
  const noteValue = formData.get("note");
  const note = typeof noteValue === "string" ? noteValue : "";
  const activate = formData.get("activate") === "1";
  const bytes = new Uint8Array(await file.arrayBuffer());
  return uploadTemplateVersion({ kind, fileName: file.name, bytes, note, activate, adminId: auth.adminId });
}

export async function activateTemplateAction(id: string): Promise<TemplateMutationResult> {
  const auth = await requireTemplateAdmin();
  if (!("adminId" in auth)) return auth;
  const valid = validDataId(id);
  if (!valid) return { ok: false, error: "Versi template tidak valid." };
  return activateTemplateVersion(valid, auth.adminId);
}

export async function deleteTemplateAction(id: string): Promise<TemplateMutationResult> {
  const auth = await requireTemplateAdmin();
  if (!("adminId" in auth)) return auth;
  const valid = validDataId(id);
  if (!valid) return { ok: false, error: "Versi template tidak valid." };
  return deleteTemplateVersion(valid, auth.adminId);
}
