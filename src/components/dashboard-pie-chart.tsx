"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Label, Pie, PieChart, Sector } from "recharts";
import type { PieSectorShapeProps } from "recharts/types/polar/Pie";

import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { buildPieSlices } from "@/lib/pie-chart-math.mjs";

export type PieDatum = { label: string; value: number; color: string; href?: string };

// Pie interaktif berbasis komponen chart shadcn (recharts). Hover pada irisan
// memperbesar irisan dan menampilkan nilainya di tengah grafik. Klik irisan
// membuka halaman detail (href). Keterangan di samping juga berupa tautan,
// sehingga pengguna keyboard tetap bisa membuka detail.
export function DashboardPieChart({ title, description, data, emptyText = "Belum ada data." }: {
  title: string;
  description?: string;
  data: PieDatum[];
  emptyText?: string;
}) {
  const router = useRouter();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const total = data.reduce((sum, item) => sum + item.value, 0);
  const percentByLabel = useMemo(
    () => new Map(buildPieSlices(data).map((slice) => [slice.label, slice.percent])),
    [data],
  );

  // Kunci stabil untuk konfigurasi chart shadcn: label dibuat menjadi slug.
  const keyOf = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const chartData = data.map((item) => ({ key: keyOf(item.label), label: item.label, value: item.value, fill: item.color, href: item.href }));
  const chartConfig = Object.fromEntries(data.map((item) => [keyOf(item.label), { label: item.label, color: item.color }])) satisfies ChartConfig;

  const active = activeIndex !== null ? chartData[activeIndex] ?? null : null;
  const summary = data.map((item) => `${item.label} ${item.value} (${percentByLabel.get(item.label) ?? 0}%)`).join(", ");
  const activate = (index: number) => setActiveIndex(index);
  const deactivate = () => setActiveIndex(null);

  return (
    <figure className="flex flex-col gap-4" data-testid="dashboard-pie">
      <figcaption>
        <p className="text-sm font-bold">{title}</p>
        {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
      </figcaption>
      {total === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
          <div role="img" aria-label={`${title}: ${summary}`} className="size-44 shrink-0">
            <ChartContainer config={chartConfig} className="h-full w-full">
              <PieChart>
                <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel nameKey="key" />} />
                <Pie
                  data={chartData}
                  dataKey="value"
                  nameKey="key"
                  innerRadius={48}
                  outerRadius={80}
                  strokeWidth={3}
                  cursor="pointer"
                  onMouseEnter={(_, index) => activate(index)}
                  onMouseLeave={deactivate}
                  onClick={(entry) => {
                    const href = (entry.payload as { href?: string } | undefined)?.href;
                    if (href) router.push(href);
                  }}
                  shape={(shapeProps: PieSectorShapeProps) => {
                    // Recharts menyertakan `key` di props shape. Key tidak boleh disebar ke JSX, jadi dipisah dan diberikan langsung.
                    const { index, outerRadius = 0, key, ...props } = shapeProps;
                    const isActive = index === activeIndex;
                    return (
                      <Sector
                        key={key ?? index}
                        {...props}
                        outerRadius={isActive ? outerRadius + 8 : outerRadius}
                        opacity={activeIndex === null || isActive ? 1 : 0.6}
                        data-testid="pie-slice"
                        data-label={chartData[index]?.label}
                        style={{ transition: "all 150ms ease", cursor: "pointer" }}
                      />
                    );
                  }}
                >
                  <Label
                    content={({ viewBox }) => {
                      if (viewBox && "cx" in viewBox && "cy" in viewBox) {
                        return (
                          <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
                            <tspan x={viewBox.cx} y={viewBox.cy} className="fill-foreground text-2xl font-bold tabular-nums">
                              {active ? active.value : total}
                            </tspan>
                            <tspan x={viewBox.cx} y={(viewBox.cy || 0) + 18} className="fill-muted-foreground text-[10px]">
                              {active ? active.label : "Total peserta"}
                            </tspan>
                          </text>
                        );
                      }
                      return null;
                    }}
                  />
                </Pie>
              </PieChart>
            </ChartContainer>
          </div>
          <ul className="grid w-full gap-2 text-sm">
            {data.map((item, index) => {
              const percent = percentByLabel.get(item.label) ?? 0;
              const isActive = index === activeIndex;
              const content = (
                <>
                  <span className="flex items-center gap-2">
                    <span aria-hidden="true" className="inline-block size-3 rounded-sm" style={{ backgroundColor: item.color }} />
                    {item.label}
                  </span>
                  <span className="font-semibold tabular-nums">
                    {item.value} <span className="font-normal text-muted-foreground">({percent}%)</span>
                  </span>
                </>
              );
              return (
                <li
                  key={item.label}
                  onMouseEnter={() => activate(index)}
                  onMouseLeave={deactivate}
                  className={`rounded-md transition-colors ${isActive ? "bg-muted" : ""}`}
                >
                  {item.href ? (
                    <Link
                      href={item.href}
                      prefetch={false}
                      onFocus={() => activate(index)}
                      onBlur={deactivate}
                      className="flex items-center justify-between gap-3 rounded-md px-1.5 py-0.5 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {content}
                    </Link>
                  ) : (
                    <div tabIndex={0} onFocus={() => activate(index)} onBlur={deactivate} className="flex items-center justify-between gap-3 rounded-md px-1.5 py-0.5 outline-none">
                      {content}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </figure>
  );
}
