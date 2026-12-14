import { getAdminSession, PERMISSION_DENIED_MESSAGE } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { previewSheets } from "@/lib/spreadsheet-preview.mjs";
import { FollowUpPermissionDenied, FollowUpSessionExpired, FollowUpSizeExceeded, withFollowUpSnapshot } from "../followup-data";
import { listForRequest, parseFollowUpRequest } from "../followup-request";
import { followUpSheets } from "../followup-workbook";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = {"Cache-Control":"private, no-store, max-age=0","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox","Cross-Origin-Resource-Policy":"same-origin","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow"};
function fail(status: number, message: string) { return new Response(message, { status, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } }); }

export async function GET(request: Request) {
  try {
    const session = await getAdminSession();
    if (!session) return fail(401, "Sesi admin diperlukan.");
    if (!adminHasPermission(session, "reports.view")) return fail(403, PERMISSION_DENIED_MESSAGE);
    const parsed = parseFollowUpRequest(new URL(request.url).searchParams);
    if (!parsed.ok) return fail(400, parsed.error);
    const value = parsed.value;
    const sheets = await withFollowUpSnapshot(value.periodId, value.kkm, (data) => {
      const list = listForRequest(data, value);
      const meta = { periodName: data.period?.name ?? "-", kkm: value.kkm, filters: value.filters, query: value.query };
      return previewSheets(followUpSheets(value.kind, list, meta));
    });
    return new Response(JSON.stringify({ sheets }), { status: 200, headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
  } catch (error) {
    if (error instanceof FollowUpSessionExpired) return fail(401, "Sesi admin telah berakhir.");
    if (error instanceof FollowUpPermissionDenied) return fail(403, PERMISSION_DENIED_MESSAGE);
    if (error instanceof FollowUpSizeExceeded) return fail(413, error.message);
    return fail(503, "Pratinjau belum dapat dibuat. Periksa PostgreSQL dan migrasi terbaru.");
  }
}
