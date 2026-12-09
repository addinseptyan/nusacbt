import { templateContentDisposition } from "@/lib/template-file-validation.mjs";
import { loadActiveTemplateFile, parseTemplateKind } from "@/lib/template-library-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Tautan unduh untuk versi template yang sedang aktif. Isinya dokumen kosong
// untuk diisi, sama seperti sebelumnya, sehingga tetap publik.
export async function GET(_request: Request, context: { params: Promise<{ kind: string }> }) {
  const { kind } = await context.params;
  const parsed = parseTemplateKind(kind);
  if (!parsed) return new Response("Tidak ditemukan.", { status: 404 });
  const result = await loadActiveTemplateFile(parsed);
  if (!result.ok) return new Response(result.error, { status: 503 });
  return new Response(new Uint8Array(result.data), {
    status: 200,
    headers: {
      "Content-Type": result.mime,
      "Content-Length": String(result.data.byteLength),
      "Content-Disposition": templateContentDisposition(result.fileName),
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
