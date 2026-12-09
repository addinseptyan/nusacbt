import { getAdminSession } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { validDataId } from "@/lib/class-validation.mjs";
import { templateContentDisposition } from "@/lib/template-file-validation.mjs";
import { loadTemplateVersionFile } from "@/lib/template-library-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const securityHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
};

// Unduh versi apa pun (termasuk yang tidak aktif) untuk ditinjau admin.
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session || !adminHasPermission(session, "templates.manage")) {
    return new Response("Tidak diizinkan.", { status: 403, headers: securityHeaders });
  }
  const id = validDataId((await context.params).id);
  if (!id) return new Response("Tidak ditemukan.", { status: 404, headers: securityHeaders });
  const result = await loadTemplateVersionFile(id);
  if (!result.ok) return new Response(result.error, { status: 404, headers: securityHeaders });
  return new Response(new Uint8Array(result.data), {
    status: 200,
    headers: {
      ...securityHeaders,
      "Content-Type": result.mime,
      "Content-Length": String(result.data.byteLength),
      "Content-Disposition": templateContentDisposition(result.fileName),
    },
  });
}
