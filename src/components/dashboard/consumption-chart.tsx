"use client";

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface ConsumptionChartDay {
  day: number;
  units: number;
  projected: boolean;
}

const RECORDED = "var(--chart-1)";
const PROJECTED_FILL = "color-mix(in oklch, var(--chart-1) 22%, transparent)";

function ChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: ConsumptionChartDay }>;
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-raised">
      <p className="font-semibold text-foreground">Day {point.day}</p>
      <p className="text-muted-foreground">
        <span className="numeric font-semibold text-foreground">{point.units} kWh</span>{" "}
        {point.projected ? "projected" : "recorded"}
      </p>
    </div>
  );
}

/**
 * Daily consumption bars. Recorded days are solid teal; projected days use the
 * same hue, lighter, with a dashed outline so the distinction never relies on
 * colour alone. A data table is provided as an accessible alternative.
 */
export function ConsumptionChart({ days, caption }: { days: ConsumptionChartDay[]; caption: string }) {
  return (
    <figure className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: RECORDED }} /> Recorded
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="size-2.5 rounded-[3px] border border-dashed"
            style={{ background: PROJECTED_FILL, borderColor: RECORDED }}
          />
          Projected
        </span>
      </div>

      <div className="h-64 w-full" role="img" aria-label={caption}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={days} margin={{ top: 4, right: 4, bottom: 0, left: -18 }} barCategoryGap={2}>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="0" />
            <XAxis
              dataKey="day"
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              interval="preserveStartEnd"
              minTickGap={12}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              width={44}
              allowDecimals={false}
            />
            <Tooltip
              cursor={{ fill: "var(--muted)", radius: 4 }}
              content={<ChartTooltip />}
              isAnimationActive={false}
            />
            <Bar dataKey="units" radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false}>
              {days.map((d) => (
                <Cell
                  key={d.day}
                  fill={d.projected ? PROJECTED_FILL : RECORDED}
                  stroke={d.projected ? RECORDED : undefined}
                  strokeDasharray={d.projected ? "3 2" : undefined}
                  strokeWidth={d.projected ? 1 : 0}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <figcaption className="sr-only">{caption}</figcaption>
      <details className="group text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">View as table</summary>
        <div className="mt-2 max-h-56 overflow-auto rounded-lg border">
          <table className="w-full text-start">
            <thead className="sticky top-0 bg-muted text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-1.5 text-start font-medium">Day</th>
                <th scope="col" className="px-3 py-1.5 text-end font-medium">Units (kWh)</th>
                <th scope="col" className="px-3 py-1.5 text-start font-medium">Type</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.day} className="border-t">
                  <td className="px-3 py-1">{d.day}</td>
                  <td className="numeric px-3 py-1 text-end">{d.units}</td>
                  <td className="px-3 py-1 text-muted-foreground">{d.projected ? "Projected" : "Recorded"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
