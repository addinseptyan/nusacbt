import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * Tombol kembali standar: outline kecil, rounded-xl, diletakkan di atas judul halaman
 * (pola Bank Soal), dengan warna primary yang menonjol. Warna teks diatur di globals.css (.back-link).
 */
export function BackLink({ href, children, className = "" }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Button asChild variant="outline" size="sm" className={`back-link rounded-xl border-primary/50 bg-background font-semibold shadow-xs hover:bg-primary/10 ${className}`.trim()}>
      <Link href={href} prefetch={false}>
        <ArrowLeft className="size-4" /> {children}
      </Link>
    </Button>
  );
}
