import type { MeterRegisterKind } from "@/domain/connections/types";
import { toScaledBigInt } from "@/domain/shared/decimal";
import {
  addDays,
  APP_TIME_ZONE,
  MS_PER_DAY,
  MS_PER_HOUR,
  startOfDay,
  startOfWeek,
  toDateKey,
  toMonthKey,
  type DateKey,
} from "@/domain/shared/time";

import {
  READING_SCALE,
  UNITS_SCALE,
  type MeterForUsage,
  type ReadingForUsage,
  type ReadingValue,
} from "./types";

/**
 * Pure usage calculations. All quantities are exact: reading values are
 * scaled BigInts (2 decimals), multipliers 4 decimals, units 6 decimals.
 *
 * Rules:
 *  - Only confirmed readings that have not been superseded are used.
 *  - Units = (reading - previous reading on the SAME meter) × that meter's
 *    multiplier, per register. Differences are never taken across meters; the
 *    first reading of every meter is a baseline with no usage.
 *  - A register that is missing from either reading contributes nothing
 *    (unknown), never zero.
 *  - Daily/weekly/monthly figures spread each interval's units evenly over
 *    its exact elapsed time and are ESTIMATES. Time not covered by any
 *    interval is missing data (null), not zero usage.
 */

/** Intervals shorter than this have no daily average (it would be meaningless). */
export const MIN_AVERAGE_INTERVAL_MS = MS_PER_HOUR;
export const DEFAULT_MISSING_READING_THRESHOLD_DAYS = 10;
/** An interval is unusual when its daily average exceeds this multiple of the recent median… */
export const UNUSUAL_FACTOR = 2n;
/** …and is at least this much higher in absolute terms (1 kWh/day, at UNITS_SCALE). */
export const UNUSUAL_MIN_INCREASE = 1_000_000n;

const TEN = 10n;

/** Scaled BigInt -> decimal string, e.g. (1234567n, 6) -> "1.234567". */
export function scaledToDecimal(value: bigint, scale: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(scale + 1, "0");
  const body = scale > 0 ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits;
  return negative ? `-${body}` : body;
}

/** Divides with rounding half away from zero. */
export function divRound(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new RangeError("Division by zero");
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const q = (n * 2n + d) / (2n * d);
  return negative ? -q : q;
}

/** Rounds a units string (6 dp) for display, e.g. "12.345678" -> "12.35", trailing zeros trimmed. */
export function formatUnits(units: string, places = 2): string {
  const scaled = toScaledBigInt(units.replace(/^-/, ""), UNITS_SCALE);
  const rounded = divRound(scaled, TEN ** BigInt(UNITS_SCALE - places));
  const text = scaledToDecimal(rounded, places);
  const trimmed = text.includes(".") ? text.replace(/\.?0+$/, "") : text;
  return units.startsWith("-") && trimmed !== "0" ? `-${trimmed}` : trimmed;
}

/** Units string -> JS number, for charts only (never for arithmetic). */
export function unitsToNumber(units: string): number {
  return Number(units);
}

// ---------------------------------------------------------------------------
// Effective readings
// ---------------------------------------------------------------------------

/** Confirmed readings that no other reading supersedes, oldest first. */
export function effectiveReadings<R extends Pick<ReadingForUsage, "id" | "status" | "supersedesId" | "readAt">>(
  readings: readonly R[],
): R[] {
  const superseded = new Set(readings.map((r) => r.supersedesId).filter((id): id is string => Boolean(id)));
  return readings
    .filter((r) => r.status === "confirmed" && !superseded.has(r.id))
    .sort((a, b) => a.readAt.localeCompare(b.readAt));
}

/** Readings that are current (not superseded), whatever their status. */
export function currentReadings<R extends Pick<ReadingForUsage, "id" | "supersedesId">>(readings: readonly R[]): R[] {
  const superseded = new Set(readings.map((r) => r.supersedesId).filter((id): id is string => Boolean(id)));
  return readings.filter((r) => !superseded.has(r.id));
}

// ---------------------------------------------------------------------------
// Intervals
// ---------------------------------------------------------------------------

export interface RegisterUsage {
  register: MeterRegisterKind;
  /** Units at UNITS_SCALE (6 dp), multiplier applied. */
  units: string;
  rolledOver: boolean;
}

export interface UsageInterval {
  id: string;
  meterId: string;
  fromReadingId: string;
  toReadingId: string;
  from: string;
  to: string;
  elapsedMs: number;
  registers: RegisterUsage[];
  /** Sum of comparable registers; null when no register is present in both readings. */
  units: string | null;
  /** Units per day (6 dp); null when units are unknown or the interval is too short. */
  dailyAverage: string | null;
  tooShortToAverage: boolean;
  /** Daily average far above the recent median — shown for review, never blocking. */
  unusual: boolean;
}

/**
 * Raw dial difference (scale 2) between two values of the same register, or
 * null if it would be negative. A rolled-over value wraps at 10^dialDigits.
 */
export function registerDifference(previous: ReadingValue, current: ReadingValue): bigint | null {
  const prev = toScaledBigInt(previous.value, READING_SCALE);
  const curr = toScaledBigInt(current.value, READING_SCALE);
  let diff = curr - prev;
  if (current.rolledOver) {
    if (!current.dialDigits) return null;
    diff += TEN ** BigInt(current.dialDigits) * TEN ** BigInt(READING_SCALE);
  }
  return diff >= 0n ? diff : null;
}

function multiplierScaled(meter: MeterForUsage): bigint {
  return toScaledBigInt(meter.multiplier, 4);
}

function median(values: bigint[]): bigint {
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2n;
}

/**
 * Usage intervals between consecutive effective readings of the same meter.
 * `readings` may contain every reading of a connection (any meter, any
 * status); filtering to effective readings happens here.
 */
export function computeIntervals(readings: readonly ReadingForUsage[], meters: readonly MeterForUsage[]): UsageInterval[] {
  const meterById = new Map(meters.map((m) => [m.id, m]));
  const byMeter = new Map<string, ReadingForUsage[]>();
  for (const r of effectiveReadings(readings)) {
    if (!meterById.has(r.meterId)) continue;
    const list = byMeter.get(r.meterId) ?? [];
    list.push(r);
    byMeter.set(r.meterId, list);
  }

  const intervals: UsageInterval[] = [];
  for (const [meterId, list] of byMeter) {
    const multiplier = multiplierScaled(meterById.get(meterId)!);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1];
      const curr = list[i];
      const elapsedMs = Date.parse(curr.readAt) - Date.parse(prev.readAt);
      const registers: RegisterUsage[] = [];
      for (const value of curr.values) {
        const before = prev.values.find((v) => v.register === value.register);
        if (!before) continue;
        const diff = registerDifference(before, value);
        if (diff === null) continue;
        registers.push({
          register: value.register,
          units: scaledToDecimal(diff * multiplier, UNITS_SCALE),
          rolledOver: value.rolledOver,
        });
      }
      const total = registers.length
        ? registers.reduce((sum, r) => sum + toScaledBigInt(r.units, UNITS_SCALE), 0n)
        : null;
      const tooShortToAverage = elapsedMs < MIN_AVERAGE_INTERVAL_MS;
      intervals.push({
        id: `${prev.id}:${curr.id}`,
        meterId,
        fromReadingId: prev.id,
        toReadingId: curr.id,
        from: prev.readAt,
        to: curr.readAt,
        elapsedMs,
        registers,
        units: total === null ? null : scaledToDecimal(total, UNITS_SCALE),
        dailyAverage:
          total === null || tooShortToAverage
            ? null
            : scaledToDecimal(divRound(total * BigInt(MS_PER_DAY), BigInt(elapsedMs)), UNITS_SCALE),
        tooShortToAverage,
        unusual: false,
      });
    }
  }

  intervals.sort((a, b) => a.to.localeCompare(b.to));
  markUnusual(intervals);
  return intervals;
}

/** Flags intervals whose daily average is far above the median of up to 6 earlier ones (≥ 2 needed). */
function markUnusual(intervals: UsageInterval[]): void {
  const history: bigint[] = [];
  for (const interval of intervals) {
    if (interval.dailyAverage === null) continue;
    const avg = toScaledBigInt(interval.dailyAverage, UNITS_SCALE);
    if (history.length >= 2) {
      interval.unusual = isUnusualIncrease(avg, median(history.slice(-6)));
    }
    history.push(avg);
  }
}

export function isUnusualIncrease(dailyAverage: bigint, baseline: bigint): boolean {
  return dailyAverage > baseline * UNUSUAL_FACTOR && dailyAverage - baseline >= UNUSUAL_MIN_INCREASE;
}

// ---------------------------------------------------------------------------
// Spreading intervals over calendar days (estimates)
// ---------------------------------------------------------------------------

export interface DayUsage {
  /** Estimated units on that day at UNITS_SCALE. */
  units: bigint;
  /** Milliseconds of the day covered by intervals with known units. */
  coveredMs: number;
}

/**
 * Spreads each interval's units evenly over its exact elapsed time and sums
 * them per calendar day in the zone. Cumulative rounding guarantees the
 * daily parts add up exactly to the interval total.
 */
export function allocateDaily(intervals: readonly UsageInterval[], timeZone = APP_TIME_ZONE): Map<DateKey, DayUsage> {
  const days = new Map<DateKey, DayUsage>();
  for (const interval of intervals) {
    if (interval.units === null || interval.elapsedMs <= 0) continue;
    const total = toScaledBigInt(interval.units, UNITS_SCALE);
    const start = Date.parse(interval.from);
    const end = Date.parse(interval.to);
    const elapsed = BigInt(end - start);
    let cursor = start;
    let day = toDateKey(start, timeZone);
    let allocated = 0n;
    while (cursor < end) {
      const dayEnd = startOfDay(addDays(day, 1), timeZone);
      const segmentEnd = Math.min(end, dayEnd);
      const cumulative = divRound(total * BigInt(segmentEnd - start), elapsed);
      const entry = days.get(day) ?? { units: 0n, coveredMs: 0 };
      entry.units += cumulative - allocated;
      entry.coveredMs += segmentEnd - cursor;
      days.set(day, entry);
      allocated = cumulative;
      cursor = segmentEnd;
      day = addDays(day, 1);
    }
  }
  return days;
}

export type Granularity = "day" | "week" | "month";

export interface UsageBucket {
  /** Day key, Monday of the week, or "YYYY-MM". */
  key: string;
  start: DateKey;
  end: DateKey;
  /** Estimated units (6 dp) for the covered part; null when nothing is known (missing data). */
  units: string | null;
  /** Share of the bucket's time covered by known intervals, 0–1. */
  coverage: number;
}

function dayLengthMs(day: DateKey, timeZone: string): number {
  return startOfDay(addDays(day, 1), timeZone) - startOfDay(day, timeZone);
}

/** Buckets between two days (inclusive). Every value is an estimate; gaps are null. */
export function buildUsageSeries(
  daily: Map<DateKey, DayUsage>,
  range: { from: DateKey; to: DateKey },
  granularity: Granularity,
  timeZone = APP_TIME_ZONE,
): UsageBucket[] {
  const buckets = new Map<string, { start: DateKey; end: DateKey; units: bigint; covered: number; length: number }>();
  for (let day = range.from; day <= range.to; day = addDays(day, 1)) {
    const key = granularity === "day" ? day : granularity === "week" ? startOfWeek(day) : toMonthKey(day);
    const bucket = buckets.get(key) ?? { start: day, end: day, units: 0n, covered: 0, length: 0 };
    const usage = daily.get(day);
    bucket.end = day;
    bucket.length += dayLengthMs(day, timeZone);
    if (usage) {
      bucket.units += usage.units;
      bucket.covered += usage.coveredMs;
    }
    buckets.set(key, bucket);
  }
  return [...buckets].map(([key, b]) => ({
    key,
    start: b.start,
    end: b.end,
    units: b.covered > 0 ? scaledToDecimal(b.units, UNITS_SCALE) : null,
    coverage: Math.min(1, b.covered / b.length),
  }));
}

// ---------------------------------------------------------------------------
// Missing readings and trends
// ---------------------------------------------------------------------------

export interface MissingPeriod {
  from: string;
  /** ISO instant, or null when the period is still ongoing (no reading since). */
  to: string | null;
  days: number;
}

/**
 * Periods longer than the threshold without any effective reading on the
 * connection (any meter). The time since the latest reading counts too.
 */
export function findMissingPeriods(
  readings: readonly Pick<ReadingForUsage, "id" | "status" | "supersedesId" | "readAt">[],
  now: number,
  thresholdDays = DEFAULT_MISSING_READING_THRESHOLD_DAYS,
): MissingPeriod[] {
  const times = [...new Set(effectiveReadings(readings).map((r) => r.readAt))];
  const thresholdMs = thresholdDays * MS_PER_DAY;
  const periods: MissingPeriod[] = [];
  for (let i = 1; i < times.length; i++) {
    const gap = Date.parse(times[i]) - Date.parse(times[i - 1]);
    if (gap > thresholdMs) periods.push({ from: times[i - 1], to: times[i], days: Math.floor(gap / MS_PER_DAY) });
  }
  const last = times.at(-1);
  if (last && now - Date.parse(last) > thresholdMs) {
    periods.push({ from: last, to: null, days: Math.floor((now - Date.parse(last)) / MS_PER_DAY) });
  }
  return periods;
}

export interface UsageTrend {
  /** Average estimated units per covered day in the recent window (6 dp). */
  recentDailyAverage: string;
  previousDailyAverage: string;
  /** Whole-percent change, or null when the previous average is zero. */
  changePercent: number | null;
}

/**
 * Compares the last `windowDays` days with the window before it, using only
 * covered time. Returns null if either window is less than half covered.
 */
export function usageTrend(
  daily: Map<DateKey, DayUsage>,
  today: DateKey,
  windowDays = 30,
  timeZone = APP_TIME_ZONE,
): UsageTrend | null {
  const window = (endDay: DateKey) => {
    let units = 0n;
    let covered = 0;
    let length = 0;
    for (let i = 0; i < windowDays; i++) {
      const day = addDays(endDay, -i);
      const usage = daily.get(day);
      length += dayLengthMs(day, timeZone);
      if (usage) {
        units += usage.units;
        covered += usage.coveredMs;
      }
    }
    return covered * 2 < length ? null : divRound(units * BigInt(MS_PER_DAY), BigInt(covered));
  };
  const recent = window(today);
  const previous = window(addDays(today, -windowDays));
  if (recent === null || previous === null) return null;
  return {
    recentDailyAverage: scaledToDecimal(recent, UNITS_SCALE),
    previousDailyAverage: scaledToDecimal(previous, UNITS_SCALE),
    changePercent: previous === 0n ? null : Number(divRound((recent - previous) * 100n, previous)),
  };
}
