import { getAdminSession } from "@/lib/admin-auth";
import { adminHasAnyPermission } from "@/lib/admin-permissions.mjs";
import { loadDashboardStatusSnapshot } from "@/lib/dashboard-data";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
};

// Status peserta dan monitoring tes untuk pembaruan otomatis dashboard.
// Monitoring hanya dikirim bila admin berhak melihatnya, sama seperti halaman dashboard.
export async function GET() {
  const session = await getAdminSession();
  if (!session) {
    return Response.json({ error: "Sesi admin tidak ditemukan." }, { status: 401, headers });
  }
  const canViewMonitoring = adminHasAnyPermission(session, ["monitoring.view", "grading_overrides.manage"]);
  try {
    const snapshot = await loadDashboardStatusSnapshot({ canViewMonitoring });
    return Response.json(snapshot, { status: 200, headers });
  } catch {
    return Response.json({ error: "Status dashboard belum dapat dimuat." }, { status: 500, headers });
  }
}
