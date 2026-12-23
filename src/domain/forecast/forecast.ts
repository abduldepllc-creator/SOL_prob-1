import { addDays, daysBetween, formatDayKey, type DateKey } from "@/domain/shared/time";

/**
 * Units forecast for the current billing cycle (pure). Phase 3.
 *
 * Simple and explainable on purpose. No paid API, no AI service, no model
 * that cannot be described in a sentence:
 *
 *   likely units a day = weighted average of
 *     - this cycle so far (weight: the days measured),
 *     - the two months before this cycle (weight: REFERENCE_WEIGHT_DAYS), when recorded,
 *     - the same dates last year (weight: REFERENCE_WEIGHT_DAYS), when recorded;
 *   likely units = units so far + days left × likely units a day.
 *
 * The low and high figures use the lowest and highest of those daily rates,
 * widened by a margin that shrinks as more of the cycle is measured. The
 * margins and the minimum amount of data were chosen with the backtest on
 * synthetic households (tests/unit/domain/forecast-backtest.test.ts,
 * docs/forecast.md). That backtest does NOT prove accuracy for real homes.
 *
 * Units only: charges come from the estimate engine, once per scenario.
 */

/** One period of earlier usage of the connection (any meter): an interval between readings, or a bill period. */
export interface UsagePeriod {
  /** Half-open [from, to): the reading on `to` closes the period. */
  from: DateKey;
  to: DateKey;
  units: number;
  source: "readings" | "bill";
}

export interface ForecastInput {
  cycleStart: DateKey;
  /** The next reading date the user confirmed: the end of the cycle. */
  nextReadingDate: DateKey;
  today: DateKey;
  /** Latest confirmed reading on the cycle's meter after the start: its date and the units used since the start. */
  latest: { date: DateKey; units: number } | null;
  /** Earlier usage of this connection, before the cycle start. */
  history: UsagePeriod[];
}

export interface ForecastOptions {
  /** Backtest only: forecast below the minimum to measure how wrong that would be. */
  minDays?: number;
  /** Backtest only: weight of the reference rates (0 = this cycle only). */
  referenceWeightDays?: number;
  /** Backtest only: margins to calibrate. */
  rangeMargins?: readonly { minDays: number; margin: number }[];
}

/**
 * Minimum data before a forecast is shown (justified by the backtest, docs/forecast.md):
 * 7 days of this cycle measured, or 3 days when earlier usage is recorded (the two months
 * before the cycle, or the same dates last year). Both give about the same backtest error.
 */
export const FORECAST_MIN_DAYS = 7;
export const FORECAST_MIN_DAYS_WITH_HISTORY = 3;
/** Weight, in days, given to each reference rate (before this cycle; last year). Chosen with the backtest. */
export const REFERENCE_WEIGHT_DAYS = 4;
/** A latest reading older than this lowers the confidence. */
export const STALE_READING_DAYS = 10;
/** Daily rates within this ratio of each other "agree". */
export const AGREEMENT_RATIO = 1.35;
/**
 * Margin on the daily rate for the low and high figures, by days measured.
 * Set so that about 8 in 10 backtest cycles end inside the range (docs/forecast.md).
 */
export const RANGE_MARGINS: readonly { minDays: number; margin: number }[] = [
  // Fewer days are left late in the cycle, and usage over a few days varies more, so the margin grows.
  { minDays: 21, margin: 0.35 },
  { minDays: 14, margin: 0.32 },
  { minDays: 0, margin: 0.3 },
];

const RECENT_WINDOW_DAYS = 60;
const RECENT_MIN_COVERED_DAYS = 14;
const LAST_YEAR_MIN_COVERED_SHARE = 0.5;

export interface RateReference {
  kind: "cycle" | "recent" | "last_year";
  from: DateKey;
  /** Exclusive. */
  to: DateKey;
  /** Days of the window with recorded usage. */
  days: number;
  unitsPerDay: number;
}

export type ConfidenceLevel = "high" | "medium" | "low";

export type ForecastOutcome =
  | {
      status: "insufficient";
      reason: "no_reading" | "too_few_days";
      daysMeasured: number;
      /** First date a reading would allow a forecast. */
      readingNeededOn: DateKey;
      message: string;
    }
  | {
      status: "forecast";
      daysMeasured: number;
      daysLeft: number;
      unitsSoFar: number;
      /** Whole units, low ≤ likely ≤ high, never below the units so far. */
      low: number;
      likely: number;
      high: number;
      likelyUnitsPerDay: number;
      rates: { cycle: RateReference; recent: RateReference | null; lastYear: RateReference | null };
      confidence: { level: ConfidenceLevel; reason: string; details: string[] };
    };

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Units a day over [from, to) from the source that covers more of it, or null when it covers fewer than minDays. */
export function windowRate(history: UsagePeriod[], from: DateKey, to: DateKey, minDays: number): { days: number; unitsPerDay: number } | null {
  let best: { days: number; units: number } | null = null;
  for (const source of ["readings", "bill"] as const) {
    let days = 0;
    let units = 0;
    for (const p of history) {
      if (p.source !== source) continue;
      const length = daysBetween(p.from, p.to);
      const overlap = daysBetween(p.from > from ? p.from : from, p.to < to ? p.to : to);
      if (length <= 0 || overlap <= 0) continue;
      days += overlap;
      units += (p.units * overlap) / length;
    }
    if (days > 0 && (!best || days > best.days)) best = { days, units };
  }
  return best && best.days >= minDays ? { days: best.days, unitsPerDay: best.units / best.days } : null;
}

export function marginFor(daysMeasured: number, margins: readonly { minDays: number; margin: number }[] = RANGE_MARGINS): number {
  return margins.find((m) => daysMeasured >= m.minDays)!.margin;
}

export function forecastUnits(input: ForecastInput, options: ForecastOptions = {}): ForecastOutcome {
  const weight = options.referenceWeightDays ?? REFERENCE_WEIGHT_DAYS;
  const { cycleStart: start, nextReadingDate: end, latest } = input;

  // Earlier usage: the two months before the cycle, and the same dates last year.
  const recentFrom = addDays(start, -RECENT_WINDOW_DAYS);
  const recentRate = windowRate(input.history, recentFrom, start, RECENT_MIN_COVERED_DAYS);
  const recent: RateReference | null = recentRate && { kind: "recent", from: recentFrom, to: start, ...recentRate };
  const lyFrom = addDays(start, -365);
  const lyTo = addDays(end, -365);
  const lyRate = windowRate(input.history, lyFrom, lyTo, Math.ceil(daysBetween(lyFrom, lyTo) * LAST_YEAR_MIN_COVERED_SHARE));
  const lastYear: RateReference | null = lyRate && { kind: "last_year", from: lyFrom, to: lyTo, ...lyRate };
  const references = [recent, lastYear].filter((r): r is RateReference => r !== null);

  const minDays = options.minDays ?? (references.length ? FORECAST_MIN_DAYS_WITH_HISTORY : FORECAST_MIN_DAYS);
  const readingNeededOn = addDays(start, minDays);
  const needs = references.length
    ? `at least ${minDays} days are needed`
    : `at least ${minDays} days are needed (${FORECAST_MIN_DAYS_WITH_HISTORY} once earlier usage is recorded)`;

  if (!latest) {
    return {
      status: "insufficient",
      reason: "no_reading",
      daysMeasured: 0,
      readingNeededOn,
      message: `No reading yet in this cycle. A reading on or after ${formatDayKey(readingNeededOn)} allows a forecast.`,
    };
  }
  const daysMeasured = daysBetween(start, latest.date);
  const complete = latest.date >= end;
  if (!complete && daysMeasured < minDays) {
    return {
      status: "insufficient",
      reason: "too_few_days",
      daysMeasured,
      readingNeededOn,
      message: `Only ${daysMeasured} day${daysMeasured === 1 ? "" : "s"} of this cycle measured; ${needs}. A reading on or after ${formatDayKey(readingNeededOn)} allows a forecast.`,
    };
  }

  const cycle: RateReference = { kind: "cycle", from: start, to: latest.date, days: daysMeasured, unitsPerDay: latest.units / Math.max(daysMeasured, 1) };

  if (complete) {
    const units = Math.round(latest.units);
    return {
      status: "forecast",
      daysMeasured,
      daysLeft: 0,
      unitsSoFar: latest.units,
      low: units,
      likely: units,
      high: units,
      likelyUnitsPerDay: cycle.unitsPerDay,
      rates: { cycle, recent, lastYear },
      confidence: {
        level: "high",
        reason: "Your reading is on or after the next reading date, so the cycle's units are measured, not forecast.",
        details: [],
      },
    };
  }

  const totalWeight = daysMeasured + weight * references.length;
  const likelyRate = (daysMeasured * cycle.unitsPerDay + references.reduce((s, r) => s + weight * r.unitsPerDay, 0)) / totalWeight;
  const all = [cycle, ...references].map((r) => r.unitsPerDay);
  const margin = marginFor(daysMeasured, options.rangeMargins);
  const lowRate = Math.min(likelyRate * (1 - margin), ...all);
  const highRate = Math.max(likelyRate * (1 + margin), ...all);
  const daysLeft = daysBetween(latest.date, end);
  const unitsSoFar = latest.units;
  const low = Math.floor(unitsSoFar + daysLeft * lowRate);
  const likely = Math.max(low, Math.round(unitsSoFar + daysLeft * likelyRate));
  const high = Math.max(likely, Math.ceil(unitsSoFar + daysLeft * highRate));

  // --- Confidence, in plain words ---------------------------------------------------------
  const minRate = Math.min(...all);
  const agree = references.length > 0 && (minRate === 0 ? Math.max(...all) === 0 : Math.max(...all) / minRate <= AGREEMENT_RATIO);
  const stale = daysBetween(latest.date, input.today) > STALE_READING_DAYS;
  let level: ConfidenceLevel = daysMeasured >= 14 && agree ? "high" : daysMeasured >= 14 || agree ? "medium" : "low";
  if (stale) level = level === "high" ? "medium" : "low";

  const details = [
    `${daysMeasured} days of this cycle measured: ${round1(cycle.unitsPerDay)} units a day so far.`,
    recent
      ? `The two months before this cycle: ${round1(recent.unitsPerDay)} units a day (${recent.days} days recorded).`
      : "No usage recorded for the two months before this cycle.",
    lastYear
      ? `The same dates last year: ${round1(lastYear.unitsPerDay)} units a day (${lastYear.days} days recorded).`
      : "No usage recorded for the same dates last year.",
  ];
  if (references.length) {
    details.push(agree ? "These daily figures are close to each other." : "These daily figures differ a lot, so the range is wider.");
  }
  if (stale) details.push(`Your latest reading is ${daysBetween(latest.date, input.today)} days old. A new reading would make the forecast more reliable.`);

  const reason =
    level === "high"
      ? `At least two weeks of this cycle are measured, and your earlier usage is similar.`
      : level === "medium"
        ? stale
          ? "Your latest reading is more than 10 days old."
          : daysMeasured >= 14
            ? references.length
              ? "At least two weeks are measured, but your earlier usage was quite different."
              : "At least two weeks are measured, but there is no earlier usage to compare with."
            : "Less than two weeks of this cycle are measured, though your earlier usage is similar."
        : stale
          ? "Your latest reading is more than 10 days old, and the data is limited."
          : references.length
            ? "Less than two weeks are measured, and your earlier usage was quite different."
            : "Less than two weeks are measured, and there is no earlier usage to compare with.";

  return {
    status: "forecast",
    daysMeasured,
    daysLeft,
    unitsSoFar,
    low,
    likely,
    high,
    likelyUnitsPerDay: likelyRate,
    rates: { cycle, recent, lastYear },
    confidence: { level, reason, details },
  };
}
