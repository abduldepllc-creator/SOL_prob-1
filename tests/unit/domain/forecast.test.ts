import { describe, expect, it } from "vitest";

import { syntheticTariffData } from "@/data/mock/synthetic-tariffs";
import { forecastUnits, windowRate, type ForecastInput, type UsagePeriod } from "@/domain/forecast/forecast";
import { forecastWarnings } from "@/domain/forecast/warnings";
import { slabLimits } from "@/domain/tariffs/estimate";

// SYNTHETIC usage and tariff data only.
const LESCO = "b1000000-0000-4000-8000-000000000001";
const RESIDENTIAL = "c1000000-0000-4000-8000-000000000001";

const base = (overrides: Partial<ForecastInput> = {}): ForecastInput => ({
  cycleStart: "2026-11-24",
  nextReadingDate: "2026-12-24",
  today: "2026-12-08",
  latest: { date: "2026-12-08", units: 140 }, // 14 days, 10 a day
  history: [],
  ...overrides,
});

/** Earlier usage at a steady rate: bill periods of ~30 days. */
function steady(from: string, months: number, perDay: number, source: UsagePeriod["source"] = "bill"): UsagePeriod[] {
  const out: UsagePeriod[] = [];
  let d = new Date(`${from}T00:00:00Z`);
  for (let i = 0; i < months; i++) {
    const next = new Date(d.getTime() + 30 * 86_400_000);
    const a = d.toISOString().slice(0, 10);
    const b = next.toISOString().slice(0, 10);
    out.push({ from: a, to: b, units: perDay * 30, source });
    d = next;
  }
  return out;
}

describe("forecast: no data and too little data", () => {
  it("no reading in the cycle: no forecast, and says which reading is needed (7 days without earlier usage)", () => {
    const f = forecastUnits(base({ latest: null }));
    expect(f).toMatchObject({ status: "insufficient", reason: "no_reading", readingNeededOn: "2026-12-01" });
    if (f.status === "insufficient") expect(f.message).toMatch(/A reading on or after 1 Dec 2026 allows a forecast/);
  });

  it("6 days without earlier usage: too little data", () => {
    const f = forecastUnits(base({ latest: { date: "2026-11-30", units: 60 } }));
    expect(f).toMatchObject({ status: "insufficient", reason: "too_few_days", daysMeasured: 6, readingNeededOn: "2026-12-01" });
    if (f.status === "insufficient") expect(f.message).toMatch(/at least 7 days are needed \(3 once earlier usage is recorded\)/);
  });

  it("with earlier usage recorded, 3 days are enough (and 2 are not)", () => {
    const history = steady("2026-09-25", 2, 10);
    expect(forecastUnits(base({ history, latest: { date: "2026-11-26", units: 20 } }))).toMatchObject({ status: "insufficient", readingNeededOn: "2026-11-27" });
    expect(forecastUnits(base({ history, latest: { date: "2026-11-27", units: 30 } })).status).toBe("forecast");
  });

  it("exactly 7 days without earlier usage gives a forecast", () => {
    expect(forecastUnits(base({ latest: { date: "2026-12-01", units: 70 } })).status).toBe("forecast");
  });
});

describe("forecast: method", () => {
  it("this cycle only: units so far + days left × rate so far, with a range around it", () => {
    const f = forecastUnits(base());
    if (f.status !== "forecast") throw new Error(f.status);
    expect(f.daysLeft).toBe(16);
    expect(f.likely).toBe(300); // 140 + 16 × 10
    expect(f.low).toBe(Math.floor(140 + 16 * 10 * 0.68)); // margin 0.32 at 14+ days
    expect(f.high).toBe(Math.ceil(140 + 16 * 10 * 1.32));
    expect(f.rates.recent).toBeNull();
    expect(f.rates.lastYear).toBeNull();
    expect(f.confidence.level).toBe("medium");
    expect(f.confidence.reason).toMatch(/no earlier usage to compare with/);
  });

  it("blends in the two months before the cycle and the same dates last year, by weight", () => {
    const history = [...steady("2025-11-01", 3, 13), ...steady("2026-09-25", 2, 12)];
    const f = forecastUnits(base({ history }));
    if (f.status !== "forecast") throw new Error(f.status);
    expect(f.rates.recent?.unitsPerDay).toBeCloseTo(12, 5);
    expect(f.rates.lastYear?.unitsPerDay).toBeCloseTo(13, 5);
    // (14 days × 10 + 4 × 12 + 4 × 13) / (14 + 4 + 4)
    expect(f.likelyUnitsPerDay).toBeCloseTo((140 + 48 + 52) / 22, 6);
    expect(f.likely).toBe(Math.round(140 + 16 * f.likelyUnitsPerDay));
    // likely × 1.32 (14.4 a day) is above every daily rate, so the margin sets the high figure.
    expect(f.high).toBe(Math.ceil(140 + 16 * f.likelyUnitsPerDay * 1.32));
    // 10, 12 and 13 a day agree (13 / 10 ≤ 1.35) and 14 days are measured.
    expect(f.confidence.level).toBe("high");
    expect(f.confidence.details.join(" ")).toMatch(/The same dates last year: 13 units a day/);
  });

  it("widens the range to the lowest and highest daily rates when they differ a lot", () => {
    const history = steady("2026-09-25", 2, 30);
    const f = forecastUnits(base({ history }));
    if (f.status !== "forecast") throw new Error(f.status);
    expect(f.high).toBe(Math.ceil(140 + 16 * 30));
    expect(f.confidence.level).toBe("medium");
    expect(f.confidence.details.join(" ")).toMatch(/differ a lot/);
  });

  it("prefers the source that covers more of a window (readings over bills, or bills when readings are sparse)", () => {
    const history: UsagePeriod[] = [
      { from: "2026-10-01", to: "2026-11-01", units: 310, source: "bill" },
      { from: "2026-10-20", to: "2026-10-25", units: 100, source: "readings" },
    ];
    expect(windowRate(history, "2026-10-01", "2026-11-01", 5)?.unitsPerDay).toBeCloseTo(10, 6);
    expect(windowRate(history, "2026-10-20", "2026-10-25", 5)?.unitsPerDay).toBeCloseTo(20, 6);
  });

  it("an old latest reading lowers the confidence and says so", () => {
    const history = steady("2026-09-25", 2, 10);
    const fresh = forecastUnits(base({ history }));
    const stale = forecastUnits(base({ history, today: "2026-12-20" }));
    if (fresh.status !== "forecast" || stale.status !== "forecast") throw new Error("no forecast");
    expect(fresh.confidence.level).toBe("high");
    expect(stale.confidence.level).toBe("medium");
    expect(stale.confidence.details.join(" ")).toMatch(/latest reading is 12 days old/);
  });

  it("a reading on the next reading date: measured, not forecast", () => {
    const f = forecastUnits(base({ latest: { date: "2026-12-24", units: 312.4 }, today: "2026-12-24" }));
    expect(f).toMatchObject({ status: "forecast", low: 312, likely: 312, high: 312, daysLeft: 0, confidence: { level: "high" } });
  });

  it("never forecasts below the units already used", () => {
    const f = forecastUnits(base({ latest: { date: "2026-12-08", units: 0 } }));
    if (f.status !== "forecast") throw new Error(f.status);
    expect(f.low).toBeGreaterThanOrEqual(0);
    expect(f.likely).toBe(0);
  });
});

describe("forecast: neutral notes near slab limits", () => {
  const data = syntheticTariffData();
  const unprotected = slabLimits(data, { providerId: LESCO, categoryId: RESIDENTIAL, rateClass: "unprotected", day: "2026-12-01" });
  const protectedSlabs = slabLimits(data, { providerId: LESCO, categoryId: RESIDENTIAL, rateClass: "protected", day: "2026-12-01" });

  it("reads the slab limits of the version in force", () => {
    expect(unprotected).toEqual({ limits: [100, 200, 300, 400], method: "whole_slab" });
    expect(protectedSlabs).toEqual({ limits: [100, 200], method: "telescopic" });
    expect(slabLimits(data, { providerId: LESCO, categoryId: RESIDENTIAL, rateClass: "unprotected", day: "2027-02-01" })).toBeNull();
  });

  it("a range that crosses a slab limit gets a note (whole slab: all units at the next rate)", () => {
    const notes = forecastWarnings({ low: 180, likely: 195, high: 230 }, "unprotected", unprotected);
    expect(notes).toEqual([
      "Your forecast is 180–230 units (likely 195). The next slab starts above 200 units; with this tariff, above 200 units all the cycle’s units are charged at the next slab’s rate.",
    ]);
  });

  it("a likely figure just below a limit gets a note even when the range does not cross it", () => {
    expect(forecastWarnings({ low: 285, likely: 295, high: 299 }, "unprotected", unprotected)).toHaveLength(1);
    expect(forecastWarnings({ low: 220, likely: 240, high: 260 }, "unprotected", unprotected)).toEqual([]);
  });

  it("protected near 200 units: explains the 200-unit limit, neutrally", () => {
    const notes = forecastWarnings({ low: 170, likely: 190, high: 215 }, "protected", protectedSlabs);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/Protected status covers up to 200 units a month/);
    expect(notes.join(" ")).not.toMatch(/should|try to|reduce|avoid/i);
  });

  it("telescopic slabs: only the units above the limit change rate", () => {
    expect(forecastWarnings({ low: 90, likely: 98, high: 120 }, "protected", protectedSlabs)[0]).toMatch(/the units above 100 are charged at the next slab’s rate/);
  });

  it("time-of-use (no slabs) and far-away ranges: no notes", () => {
    expect(forecastWarnings({ low: 500, likely: 600, high: 700 }, null, null)).toEqual([]);
  });
});
