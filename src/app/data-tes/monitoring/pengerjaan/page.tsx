import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { AccessDenied } from "@/components/access-denied";
import { ParticipantResetLoginButton } from "@/components/participant-reset-login-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requireAdminAccess } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { loadWorkStatusPage, type WorkFilter, type WorkStatusRow } from "@/lib/participant-status-detail";

export const metadata = { title: "Detail Pengerjaan Tes", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const filters: { id: WorkFilter; label: string }[] = [
  { id: "semua", label: "Semua" },
  { id: "mengerjakan", label: "Sedang mengerjakan" },
  { id: "selesai", label: "Selesai" },
  { id: "belum", label: "Belum mulai" },
];

function parseFilter(value: string | undefined): WorkFilter {
  return filters.some((item) => item.id === value) ? (value as WorkFilter) : "semua";
}

function WorkBadge({ status }: { status: WorkStatusRow["status"] }) {
  if (status === "mengerjakan") return <Badge className="bg-amber-500 text-[10px] text-white hover:bg-amber-500">Sedang mengerjakan</Badge>;
  if (status === "selesai") return <Badge className="bg-blue-600 text-[10px] text-white hover:bg-blue-600">Selesai</Badge>;
  return <Badge variant="secondary" className="text-[10px]">Belum mulai</Badge>;
}

export default async function WorkStatusPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const { admin, allowed } = await requireAdminAccess("monitoring.view", "grading_overrides.manage");
  if (!allowed) return <AccessDenied section="Data tes" title="Detail Pengerjaan Tes" />;
  const canManageAccounts = adminHasPermission(admin, "participant_accounts.manage");
  const { filter: rawFilter } = await searchParams;
  const filter = parseFilter(rawFilter);
  const data = await loadWorkStatusPage(filter);

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-12 pt-7 sm:px-7 lg:px-9 lg:pt-9">
      <Button asChild variant="ghost" className="mb-4 h-9 rounded-lg text-[12px] font-semibold text-primary">
        <Link href="/data-tes/monitoring" prefetch={false}><ArrowLeft className="size-4" /> Kembali ke Monitoring</Link>
      </Button>
      <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Data tes · Monitoring</p>
      <h1 className="mt-1 text-[26px] leading-tight font-bold tracking-tight sm:text-[30px]">Detail Pengerjaan Tes</h1>
      <p className="mt-2 text-[13px] text-muted-foreground">
        Status tiap peserta pada periode login aktif, dan tes yang sedang dikerjakan. Status mengikuti pie chart dashboard.
      </p>

      <nav aria-label="Filter pengerjaan tes" className="mt-6 flex flex-wrap gap-2">
        {filters.map((item) => {
          const active = item.id === filter;
          return (
            <Link
              key={item.id}
              href={item.id === "semua" ? "/data-tes/monitoring/pengerjaan" : `/data-tes/monitoring/pengerjaan?filter=${item.id}`}
              prefetch={false}
              aria-current={active ? "page" : undefined}
              className={`rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors ${active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted"}`}
            >
              {item.label} <span className="tabular-nums opacity-80">({data.counts[item.id]})</span>
            </Link>
          );
        })}
      </nav>

      <Card className="mt-5 gap-0 rounded-[18px] bg-card p-0 ring-1 ring-border">
        {data.rows.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-muted-foreground">Tidak ada peserta pada filter ini.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-xs" aria-label="Detail pengerjaan tes peserta">
              <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Nama peserta</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Kelas</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Nomor peserta</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Status</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Tes yang sedang dikerjakan</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-semibold">Tes selesai</th>
                  {canManageAccounts ? <th scope="col" className="px-4 py-2.5 text-right font-semibold">Aksi</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.rows.map((row) => (
                  <tr key={row.identityId} data-testid="work-status-row" className="align-middle">
                    <td className="px-4 py-2.5 font-semibold text-foreground">{row.studentName}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{row.className ?? "—"}</td>
                    <td className="px-4 py-2.5 font-mono tabular-nums">{row.participantNumber}</td>
                    <td className="px-4 py-2.5"><WorkBadge status={row.status} /></td>
                    <td className="px-4 py-2.5">
                      {row.workingTests.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {row.workingTests.map((name) => (
                            <Badge key={name} variant="outline" className="text-[10px]">{name}</Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">{row.doneCount}</td>
                    {canManageAccounts ? (
                      <td className="px-4 py-2.5 text-right">
                        <ParticipantResetLoginButton
                          identityId={row.identityId}
                          periodId={row.periodId}
                          identityRevision={row.revision}
                          participantName={row.studentName}
                          participantNumber={row.participantNumber}
                        />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
