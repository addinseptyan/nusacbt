import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { AccessDenied } from "@/components/access-denied";
import { ParticipantResetLoginButton } from "@/components/participant-reset-login-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requireAdminAccess } from "@/lib/admin-auth";
import { adminHasPermission } from "@/lib/admin-permissions.mjs";
import { loadLoginStatusPage, type LoginFilter, type LoginStatusRow } from "@/lib/participant-status-detail";

export const metadata = { title: "Status Login Peserta" };
export const dynamic = "force-dynamic";

const filters: { id: LoginFilter; label: string }[] = [
  { id: "semua", label: "Semua" },
  { id: "sudah", label: "Sudah login" },
  { id: "belum", label: "Belum login" },
  { id: "ditangguhkan", label: "Ditangguhkan" },
];

function parseFilter(value: string | undefined): LoginFilter {
  return filters.some((item) => item.id === value) ? (value as LoginFilter) : "semua";
}

function LoginBadge({ row }: { row: LoginStatusRow }) {
  if (row.suspensionReason !== null) {
    return <Badge variant="destructive" className="text-[10px]" title={row.suspensionReason}>Ditangguhkan</Badge>;
  }
  if (!row.loginEnabled) return <Badge variant="outline" className="text-[10px]">Login nonaktif</Badge>;
  if (row.loggedIn) return <Badge className="bg-emerald-600 text-[10px] text-white hover:bg-emerald-600">Sudah login</Badge>;
  return <Badge variant="secondary" className="text-[10px]">Belum login</Badge>;
}

export default async function LoginStatusPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const { admin, allowed } = await requireAdminAccess("participant_accounts.manage", "participant_passwords.manage");
  if (!allowed) return <AccessDenied section="Data peserta" title="Status Login Peserta" />;
  const canManageAccounts = adminHasPermission(admin, "participant_accounts.manage");
  const { filter: rawFilter } = await searchParams;
  const filter = parseFilter(rawFilter);
  const data = await loadLoginStatusPage(filter);

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-12 pt-7 sm:px-7 lg:px-9 lg:pt-9">
      <Button asChild variant="ghost" className="mb-4 h-9 rounded-lg text-[12px] font-semibold text-primary">
        <Link href="/data-peserta/akun" prefetch={false}><ArrowLeft className="size-4" /> Kembali ke Akun Peserta</Link>
      </Button>
      <p className="text-[10px] font-bold tracking-[0.15em] text-primary uppercase">Data peserta · Akun</p>
      <h1 className="mt-1 text-[26px] leading-tight font-bold tracking-tight sm:text-[30px]">Status Login Peserta</h1>
      <p className="mt-2 text-[13px] text-muted-foreground">
        Daftar peserta pada periode login aktif, beserta status login. Reset login mengakhiri sesi dan membuka kunci login serta token.
        Sandi tidak diubah.
      </p>

      <nav aria-label="Filter status login" className="mt-6 flex flex-wrap gap-2">
        {filters.map((item) => {
          const active = item.id === filter;
          return (
            <Link
              key={item.id}
              href={item.id === "semua" ? "/data-peserta/akun/status-login" : `/data-peserta/akun/status-login?filter=${item.id}`}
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
            <table className="w-full min-w-[860px] text-left text-xs" aria-label="Status login peserta">
              <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Nama peserta</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Kelas</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Nomor peserta</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Username</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Status login</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Terakhir login ({data.defaultTimeZone})</th>
                  {canManageAccounts ? <th scope="col" className="px-4 py-2.5 text-right font-semibold">Aksi</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.rows.map((row) => (
                  <tr key={row.identityId} data-testid="login-status-row" className="align-middle">
                    <td className="px-4 py-2.5 font-semibold text-foreground">{row.studentName}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{row.className ?? "—"}</td>
                    <td className="px-4 py-2.5 font-mono tabular-nums">{row.participantNumber}</td>
                    <td className="px-4 py-2.5 font-mono">{row.username}</td>
                    <td className="px-4 py-2.5"><LoginBadge row={row} /></td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground tabular-nums">{row.lastLoginLabel ?? "Belum pernah"}</td>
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
