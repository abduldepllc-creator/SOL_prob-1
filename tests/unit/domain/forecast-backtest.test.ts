import { writeFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { FORECAST_MIN_DAYS, FORECAST_MIN_DAYS_WITH_HISTORY, forecastUnits, type ConfidenceLevel } from "@/domain/forecast/forecast";
import { addDays } from "@/domain/shared/time";

import { historyBefore, syntheticHousehold, usage } from "../../support/synthetic-households";

/**
 * Forecast backtest on SYNTHETIC households (tests/support/synthetic-households.ts).
 *
 * For every household and every billing cycle of its second year, the forecast
 * is made as if on the day of the user's last reading within the first N days
 * of the cycle, using only what was known then, and compared with the cycle's
 * actual units. This checks the method and sets its margins and minimum data;
 * it does NOT prove accuracy for real households, whose usage may behave
 * differently from these made-up patterns.
 *
 * Set FORECAST_BACKTEST_REPORT=<file> to write the full results as JSON
 * (docs/forecast.md quotes them).
 */

const HOUSEHOLDS = 300;
const DAYS_MEASURED = [3, 5, 7, 10, 14, 21] as const;

interface Sample {
  nominal: number;
  ape: number;
  /** Same forecast for a new user: no earlier usage recorded. */
  apeNoHistory: number;
  apeCycleOnly: number;
  inRange: boolean;
  widthShare: number;
  level: ConfidenceLevel;
}

function percentile(values: number[], p: number) {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

function runBacktest() {
  const samples: Sample[] = [];
  let skippedNoReading = 0;
  for (let id = 0; id < HOUSEHOLDS; id++) {
    const h = syntheticHousehold(id);
    for (let i = 12; i < h.billDates.length - 1; i++) {
      const start = h.billDates[i];
      const end = h.billDates[i + 1];
      const actual = usage(h, start, end);
      if (actual <= 0) continue;
      for (const nominal of DAYS_MEASURED) {
        const latestDate = h.readingDates.filter((d) => d > start && d <= addDays(start, nominal) && d < end).at(-1);
        if (!latestDate) {
          skippedNoReading++;
          continue;
        }
        const input = {
          cycleStart: start,
          nextReadingDate: end,
          today: latestDate,
          latest: { date: latestDate, units: usage(h, start, latestDate) },
          history: historyBefore(h, start),
        };
        const f = forecastUnits(input, { minDays: 1 });
        const base = forecastUnits(input, { minDays: 1, referenceWeightDays: 0 });
        const fresh = forecastUnits({ ...input, history: [] }, { minDays: 1 });
        if (f.status !== "forecast" || base.status !== "forecast" || fresh.status !== "forecast") continue;
        samples.push({
          nominal,
          ape: Math.abs(f.likely - actual) / actual,
          apeNoHistory: Math.abs(fresh.likely - actual) / actual,
          apeCycleOnly: Math.abs(base.likely - actual) / actual,
          inRange: f.low <= actual && actual <= f.high,
          widthShare: (f.high - f.low) / actual,
          level: f.confidence.level,
        });
      }
    }
  }
  const summarize = (list: Sample[]) => ({
    n: list.length,
    meanAbsPctError: +(100 * (list.reduce((s, x) => s + x.ape, 0) / list.length)).toFixed(1),
    medianAbsPctError: +(100 * percentile(list.map((x) => x.ape), 0.5)).toFixed(1),
    p90AbsPctError: +(100 * percentile(list.map((x) => x.ape), 0.9)).toFixed(1),
    meanAbsPctErrorNoHistory: +(100 * (list.reduce((s, x) => s + x.apeNoHistory, 0) / list.length)).toFixed(1),
    meanAbsPctErrorCycleOnly: +(100 * (list.reduce((s, x) => s + x.apeCycleOnly, 0) / list.length)).toFixed(1),
    insideRangePct: +(100 * (list.filter((x) => x.inRange).length / list.length)).toFixed(1),
    meanRangeWidthPct: +(100 * (list.reduce((s, x) => s + x.widthShare, 0) / list.length)).toFixed(1),
  });
  const byDays = Object.fromEntries(DAYS_MEASURED.map((d) => [d, summarize(samples.filter((s) => s.nominal === d))]));
  // Every synthetic cycle in year two has earlier usage, so forecasts are shown from 3 days.
  const shown = samples.filter((s) => s.nominal >= FORECAST_MIN_DAYS_WITH_HISTORY);
  const byConfidence = Object.fromEntries((["high", "medium", "low"] as const).map((l) => [l, summarize(shown.filter((s) => s.level === l))]));
  return { households: HOUSEHOLDS, skippedNoReading, byDays, shown: summarize(shown), byConfidence };
}

const result = runBacktest();
if (process.env.FORECAST_BACKTEST_REPORT) writeFileSync(process.env.FORECAST_BACKTEST_REPORT, JSON.stringify(result, null, 2));

describe("forecast backtest (synthetic households; not proof of accuracy for real homes)", () => {
  it("has enough cycles to measure", () => {
    expect(result.shown.n).toBeGreaterThan(5_000);
  });

  it("the error shrinks as more of the cycle is measured", () => {
    const mape = DAYS_MEASURED.map((d) => result.byDays[d].meanAbsPctError);
    for (let i = 1; i < mape.length; i++) expect(mape[i]).toBeLessThan(mape[i - 1]);
  });

  it("justifies the minimum: 3 days with earlier usage are about as accurate as 7 days without", () => {
    const withHistory3 = result.byDays[FORECAST_MIN_DAYS_WITH_HISTORY].meanAbsPctError;
    const without7 = result.byDays[FORECAST_MIN_DAYS].meanAbsPctErrorNoHistory;
    expect(withHistory3).toBeLessThanOrEqual(without7);
    // Without earlier usage, fewer than 7 days is clearly worse than 7.
    expect(result.byDays[3].meanAbsPctErrorNoHistory).toBeGreaterThan(without7 * 1.15);
    expect(result.byDays[5].meanAbsPctErrorNoHistory).toBeGreaterThan(without7);
  });

  it("blending in earlier usage beats this cycle's rate alone in the first two weeks", () => {
    for (const d of [3, 5, 7, 10] as const) expect(result.byDays[d].meanAbsPctError).toBeLessThan(result.byDays[d].meanAbsPctErrorCycleOnly);
  });

  it("about 8 in 10 actual totals fall inside the low–high range once a forecast is shown", () => {
    for (const d of DAYS_MEASURED) expect(result.byDays[d].insideRangePct).toBeGreaterThanOrEqual(78);
  });

  it("confidence levels mean something: high is more accurate than medium, medium than low", () => {
    expect(result.byConfidence.high.meanAbsPctError).toBeLessThan(result.byConfidence.medium.meanAbsPctError);
    expect(result.byConfidence.medium.meanAbsPctError).toBeLessThan(result.byConfidence.low.meanAbsPctError);
  });

  it("is deterministic (same synthetic data every run)", () => {
    expect(syntheticHousehold(7)).toEqual(syntheticHousehold(7));
  });
});
