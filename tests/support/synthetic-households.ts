import type { UsagePeriod } from "@/domain/forecast/forecast";
import { addDays, daysBetween, type DateKey } from "@/domain/shared/time";

/**
 * SYNTHETIC households for the forecast backtest. Made-up usage only: no real
 * household, bill or reading is used. Deterministic (seeded), so the reported
 * error is reproducible.
 *
 * Each household has a base level, a summer peak of its own size, weekend
 * effects, day-to-day noise, guests (higher usage for a few days), absences
 * (very low usage) and sometimes a lasting step up (e.g. a new AC). Bills are
 * read around the 24th; the user reads the meter every 3–12 days.
 */

export interface SyntheticHousehold {
  id: number;
  /** Units used on each day from FIRST_DAY. */
  daily: number[];
  /** Bill reading dates (cycle boundaries). */
  billDates: DateKey[];
  /** The user's own reading dates. */
  readingDates: DateKey[];
}

export const FIRST_DAY: DateKey = "2025-01-01";
export const DAYS = 730;

/** mulberry32: small seeded generator. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(r: () => number) {
  const u = Math.max(r(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

export function syntheticHousehold(id: number): SyntheticHousehold {
  const r = rng(1000 + id * 7919);
  const base = 4 + r() * 16;
  const amplitude = 0.2 + r() * 0.7;
  const peakDay = 170 + r() * 50;
  const weekend = 1 + (r() - 0.3) * 0.25;
  const sigma = 0.12 + r() * 0.2;
  const multiplier = new Array<number>(DAYS).fill(1);
  const events = (count: number, minLen: number, maxLen: number, factor: () => number) => {
    for (let k = 0; k < count; k++) {
      const start = Math.floor(r() * DAYS);
      const len = minLen + Math.floor(r() * (maxLen - minLen + 1));
      const f = factor();
      for (let d = start; d < Math.min(DAYS, start + len); d++) multiplier[d] *= f;
    }
  };
  events(6, 3, 10, () => 1.3 + r() * 0.8); // guests
  events(3, 4, 14, () => 0.1 + r() * 0.2); // away
  if (r() < 0.15) {
    const from = Math.floor(r() * DAYS);
    for (let d = from; d < DAYS; d++) multiplier[d] *= 1.2 + r() * 0.3; // lasting step up
  }
  const daily = Array.from({ length: DAYS }, (_, d) => {
    const date = addDays(FIRST_DAY, d);
    const doy = daysBetween(`${date.slice(0, 4)}-01-01`, date);
    const season = 1 + amplitude * Math.cos((2 * Math.PI * (doy - peakDay)) / 365);
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const week = weekday === 0 || weekday === 6 ? weekend : 1;
    const noise = Math.exp(sigma * normal(r) - (sigma * sigma) / 2);
    return Math.max(0, base * season * week * noise * multiplier[d]);
  });
  const billDates: DateKey[] = [];
  for (let m = 0; m < 24; m++) {
    const month = new Date(Date.UTC(2025, m, 1));
    const day = 22 + Math.floor(r() * 5);
    billDates.push(`${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  }
  const readingDates: DateKey[] = [];
  for (let d = 2 + Math.floor(r() * 5); d < DAYS; d += 3 + Math.floor(r() * 10)) readingDates.push(addDays(FIRST_DAY, d));
  return { id, daily, billDates, readingDates };
}

/** Units used on days [from, to). */
export function usage(h: SyntheticHousehold, from: DateKey, to: DateKey): number {
  const a = Math.max(0, daysBetween(FIRST_DAY, from));
  const b = Math.min(DAYS, daysBetween(FIRST_DAY, to));
  let sum = 0;
  for (let d = a; d < b; d++) sum += h.daily[d];
  return sum;
}

/** Everything the app would know before `cutoff`: bill periods and the user's reading intervals. */
export function historyBefore(h: SyntheticHousehold, cutoff: DateKey): UsagePeriod[] {
  const out: UsagePeriod[] = [];
  for (let i = 1; i < h.billDates.length && h.billDates[i] <= cutoff; i++) {
    out.push({ from: h.billDates[i - 1], to: h.billDates[i], units: usage(h, h.billDates[i - 1], h.billDates[i]), source: "bill" });
  }
  const reads = h.readingDates.filter((d) => d <= cutoff);
  for (let i = 1; i < reads.length; i++) out.push({ from: reads[i - 1], to: reads[i], units: usage(h, reads[i - 1], reads[i]), source: "readings" });
  return out;
}
