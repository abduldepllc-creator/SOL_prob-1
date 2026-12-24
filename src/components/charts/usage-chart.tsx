"use client";

import { Bar, BarChart, CartesianGrid, Cell, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface UsageChartBucket {
  key: string;
  /** Short axis label, e.g. "3 Dec" or "Dec 26". */
  label: string;
  /** Longer label for the tooltip and table, e.g. "Week of 1 Dec 2026". */
  longLabel: string;
  /** Estimated kWh (rounded for display), or null when there is no data. */
  units: number | null;
  /** Share of the period covered by readings, 0–1. */
  coverage: number;
}

const FULL = "var(--chart-1)";
const PARTIAL = "color-mix(in oklch, var(--chart-1) 35%, transparent)";
const GAP = "url(#usage-gap-hatch)";

function percent(coverage: number) {
  return `${Math.round(coverage * 100)}%`;
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: UsageChartBucket }> }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-raised">
      <p className="font-semibold text-foreground">{point.longLabel}</p>
      {point.units === null ? (
        <p className="text-muted-foreground">No data: no readings cover this period</p>
      ) : (
        <p className="text-muted-foreground">
          <span className="numeric font-semibold text-foreground">≈ {point.units.toLocaleString("en-PK")} kWh</span> estimated
          {point.coverage < 0.999 ? ` · ${percent(point.coverage)} covered` : ""}
        </p>
      )}
    </div>
  );
}

/**
 * Estimated usage per day, week or month. Values spread readings evenly over
 * time, so every bar is an estimate. Partly covered periods are lighter with a
 * dashed outline; periods without data show a hatched "no data" column — never
 * a zero bar. The table view is the accessible equivalent.
 */
export function UsageChart({
  buckets,
  caption,
  periodLabel,
  height = 256,
}: {
  buckets: UsageChartBucket[];
  caption: string;
  periodLabel: string;
  height?: number;
}) {
  const gaps = buckets.filter((b) => b.units === null);
  const hasPartial = buckets.some((b) => b.units !== null && b.coverage < 0.999);
  return (
    <figure className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: FULL }} /> Estimated usage
        </span>
        {hasPartial ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px] border border-dashed" style={{ background: PARTIAL, borderColor: FULL }} />
            Partly covered
          </span>
        ) : null}
        {gaps.length ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="usage-gap-swatch size-2.5 rounded-[3px] border" /> No data
          </span>
        ) : null}
      </div>

      <div className="w-full min-w-0" style={{ height }} role="img" aria-label={caption}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={buckets} margin={{ top: 4, right: 4, bottom: 0, left: -12 }} barCategoryGap={2}>
            <defs>
              <pattern id="usage-gap-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="6" height="6" fill="var(--muted)" />
                <line x1="0" y1="0" x2="0" y2="6" stroke="var(--border)" strokeWidth="2" />
              </pattern>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            {gaps.map((g) => (
              <ReferenceArea key={g.key} x1={g.label} x2={g.label} fill={GAP} fillOpacity={1} ifOverflow="extendDomain" />
            ))}
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              interval="preserveStartEnd"
              minTickGap={14}
            />
            <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} width={48} allowDecimals={false} />
            <Tooltip cursor={{ fill: "var(--muted)", radius: 4 }} content={<ChartTooltip />} isAnimationActive={false} />
            <Bar dataKey="units" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false}>
              {buckets.map((b) => {
                const partial = b.coverage < 0.999;
                return (
                  <Cell
                    key={b.key}
                    fill={partial ? PARTIAL : FULL}
                    stroke={partial ? FULL : undefined}
                    strokeDasharray={partial ? "3 2" : undefined}
                    strokeWidth={partial ? 1 : 0}
                  />
                );
              })}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <figcaption className="sr-only">{caption}</figcaption>
      <details className="group text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">View as table</summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-lg border">
          <table className="w-full text-start">
            <caption className="sr-only">{caption}</caption>
            <thead className="sticky top-0 bg-muted text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-1.5 text-start font-medium">{periodLabel}</th>
                <th scope="col" className="px-3 py-1.5 text-end font-medium">Estimated units (kWh)</th>
                <th scope="col" className="px-3 py-1.5 text-end font-medium">Covered by readings</th>
              </tr>
            </thead>
            <tbody>
              {buckets.map((b) => (
                <tr key={b.key} className="border-t">
                  <th scope="row" className="px-3 py-1 text-start font-normal">{b.longLabel}</th>
                  <td className="numeric px-3 py-1 text-end">{b.units === null ? "No data" : `≈ ${b.units.toLocaleString("en-PK")}`}</td>
                  <td className="numeric px-3 py-1 text-end text-muted-foreground">{b.units === null ? "—" : percent(b.coverage)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
