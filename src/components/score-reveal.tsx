import { Eye, EyeOff } from "lucide-react";

/**
 * Penyamaran visual, bukan kontrol akses. Nilai hanya boleh diberikan oleh
 * server setelah memeriksa sesi, kepemilikan, status selesai, dan kebijakan.
 * <details> tetap bisa dibuka dengan keyboard maupun tanpa JavaScript.
 */
export function ScoreReveal({ score }: { score: string }) {
  return (
    <details className="group min-w-0" data-testid="score-reveal">
      <summary className="flex w-fit max-w-full cursor-pointer list-none flex-wrap items-center gap-2 rounded-lg py-1 text-sm font-semibold text-accent-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
        <span className="sr-only group-open:hidden">Nilai disamarkan. </span>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 group-open:hidden">
          <Eye className="size-4" aria-hidden="true" /> Perlihatkan nilai
        </span>
        <span className="hidden items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 group-open:inline-flex">
          <EyeOff className="size-4" aria-hidden="true" /> Samarkan nilai
        </span>
      </summary>
      <p className="mt-1 text-3xl font-bold tabular-nums text-accent-foreground" data-testid="score-value">
        {score}
      </p>
    </details>
  );
}
