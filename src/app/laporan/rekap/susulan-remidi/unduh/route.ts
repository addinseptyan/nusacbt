import { getAdminSession, PERMISSION_DENIED_MESSAGE } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { contentDisposition, sanitizeExportName, xlsxFileName } from "@/lib/export-filename.mjs";
import { FollowUpPermissionDenied, FollowUpSessionExpired, FollowUpSizeExceeded, withFollowUpSnapshot } from "../followup-data";
import { listForRequest, parseFollowUpRequest } from "../followup-request";
import { createFollowUpWorkbook } from "../followup-workbook";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = {"Cache-Control":"private, no-store, max-age=0","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox","Cross-Origin-Resource-Policy":"same-origin","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow"};
function fail(status: number, message: string) { return new Response(message, { status, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } }); }

export async function GET(request: Request) {
  try {
    const session = await getAdminSession();
    if (!session) return fail(401, "Sesi admin diperlukan.");
    if (!adminHasPermission(session, "reports.view")) return fail(403, PERMISSION_DENIED_MESSAGE);
    const searchParams = new URL(request.url).searchParams;
    const fileName = sanitizeExportName(searchParams.get("nama") ?? "", "susulan-remidi");
    const parsed = parseFollowUpRequest(searchParams);
    if (!parsed.ok) return fail(400, parsed.error);
    const value = parsed.value;
    const workbook = await withFollowUpSnapshot(value.periodId, value.kkm, (data) => {
      const list = listForRequest(data, value);
      return createFollowUpWorkbook(value.kind, list, { periodName: data.period?.name ?? "-", kkm: value.kkm, filters: value.filters, query: value.query });
    });
    return new Response(new Uint8Array(workbook), { status: 200, headers: { ...headers, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": contentDisposition(xlsxFileName(fileName)) } });
  } catch (error) {
    if (error instanceof FollowUpSessionExpired) return fail(401, "Sesi admin telah berakhir.");
    if (error instanceof FollowUpPermissionDenied) return fail(403, PERMISSION_DENIED_MESSAGE);
    if (error instanceof FollowUpSizeExceeded) return fail(413, error.message);
    return fail(503, "Rekap belum dapat dibuat. Periksa PostgreSQL dan migrasi terbaru.");
  }
}
