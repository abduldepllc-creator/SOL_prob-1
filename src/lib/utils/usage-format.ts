import type { Granularity, UsageBucket } from "@/domain/readings/usage";
import { formatUnits } from "@/domain/readings/usage";
import { addDays } from "@/domain/shared/time";

/** Display helpers for usage values (exact strings in, rounded text out). */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dayLabel(day: string, withYear = false) {
  const [y, m, d] = day.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]}${withYear ? ` ${y}` : ""}`;
}

export function monthLabel(month: string, short = false) {
  const [y, m] = month.split("-");
  return short ? `${MONTHS[Number(m) - 1]} ${y.slice(2)}` : `${MONTHS[Number(m) - 1]} ${y}`;
}

/** "12.345678" -> "12.3 kWh"; null -> "—". */
export function unitsText(units: string | null, places = 1): string {
  return units === null ? "—" : `${formatUnits(units, places)} kWh`;
}

export function toChartBuckets(buckets: UsageBucket[], granularity: Granularity) {
  return buckets.map((b) => ({
    key: b.key,
    label: granularity === "month" ? monthLabel(b.key, true) : dayLabel(b.key),
    longLabel:
      granularity === "day"
        ? dayLabel(b.key, true)
        : granularity === "week"
          ? `Week of ${dayLabel(b.key, true)} – ${dayLabel(addDays(b.key, 6))}`
          : monthLabel(b.key),
    units: b.units === null ? null : Number(formatUnits(b.units, 1)),
    coverage: b.coverage,
  }));
}
