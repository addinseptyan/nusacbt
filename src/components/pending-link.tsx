"use client";

import Link, { useLinkStatus } from "next/link";
import { type ComponentProps } from "react";
import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

// Indikator muncul segera setelah link diklik, sebelum halaman baru selesai
// dirender. Klik tidak lagi terasa diabaikan saat server masih menyiapkan data.
// Skeleton lewat loading.tsx sengaja tidak dipakai: Suspense menyembunyikan
// konten di balik JavaScript sehingga fallback tanpa JavaScript ikut hilang.
function LinkPendingIndicator({ className }: { className?: string }) {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span role="status" aria-live="polite" className={cn("inline-flex items-center text-primary", className)}>
      <Loader2 aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />
      <span className="sr-only">Memuat halaman</span>
    </span>
  );
}

type PendingLinkProps = ComponentProps<typeof Link> & { pendingClassName?: string };

export function PendingLink({ children, pendingClassName, ...props }: PendingLinkProps) {
  return (
    <Link {...props} prefetch={false}>
      {children}
      <LinkPendingIndicator className={pendingClassName ?? "ml-auto"} />
    </Link>
  );
}
