import { describe, expect, it } from "vitest";

import type { MeteringMode } from "@/domain/connections/types";
import {
  applianceUnits,
  parseChange,
  simulate,
  slabCrossings,
  statusNotes,
  type ApplianceChange,
  type RawChange,
  type ScenarioResult,
  type StartFigure,
} from "@/domain/simulator/simulate";

/** Demo data only: every appliance and figure below is made up. */

type Ctx = { meteringMode: MeteringMode; maxDays: number };
const std: Ctx = { meteringMode: "standard", maxDays: 30 };
const tou: Ctx = { meteringMode: "time_of_use", maxDays: 30 };
const parsed = (raw: RawChange, ctx = std): ApplianceChange => {
  const r = parseChange(raw, ctx);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.change;
};
const errs = (raw: RawChange, ctx = std) => {
  const r = parseChange(raw, ctx);
  if (r.ok) throw new Error("expected errors");
  return r.errors;
};
const total = (units: string): StartFigure[] => [{ scenario: "bill", units: { kind: "total", total: units } }];
const range = (low: string, likely: string, high: string): StartFigure[] => [
  { scenario: "low", units: { kind: "total", total: low } },
  { scenario: "likely", units: { kind: "total", total: likely } },
  { scenario: "high", units: { kind: "total", total: high } },
];
const run = (start: StartFigure[], raw: RawChange, ctx = std) => {
  const r = simulate(start, parsed(raw, ctx));
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.simulation;
};

describe("units of one appliance", () => {
  it("quantity × watts × hours × days ÷ 1000", () => {
    expect(applianceUnits(parsed({ quantity: "2", watts: "100", hours: "10", days: "30" }).now)).toEqual({ kind: "total", total: "60.00" });
  });

  it("share of time at full power scales it (a fridge or inverter AC that does not run at full power all the time)", () => {
    // 1 × 150 W × 50% × 24 h × 30 days ÷ 1000 = 54 units.
    expect(applianceUnits(parsed({ quantity: "1", watts: "150", fullPowerPercent: "50", hours: "24", days: "30" }).now)).toEqual({ kind: "total", total: "54.00" });
  });

  it("the share defaults to 100% (always at full power: an upper limit, never an invented figure)", () => {
    expect(parsed({ quantity: "1", watts: "150", hours: "24", days: "30" }).now.fullPowerPercent).toBe(100);
  });

  it("exact decimals, rounded once, half away from zero", () => {
    // 1 × 7 W × 0.25 h × 3 days = 5.25 Wh = 0.00525 units → 0.01.
    expect(applianceUnits(parsed({ quantity: "1", watts: "7", hours: "0.25", days: "3" }).now)).toEqual({ kind: "total", total: "0.01" });
    // 1 × 1 W × 0.01 h × 30 days = 0.0003 units → 0.00.
    expect(applianceUnits(parsed({ quantity: "1", watts: "1", hours: "0.01", days: "30" }).now)).toEqual({ kind: "total", total: "0.00" });
  });

  it("time of use: peak and off-peak separately", () => {
    expect(applianceUnits(parsed({ quantity: "1", watts: "1000", peak: "3", offPeak: "2", days: "30" }, tou).now)).toEqual({
      kind: "time_of_use",
      peak: "90.00",
      offPeak: "60.00",
    });
  });
});

describe("typed values", () => {
  it("blank 'after' values keep the 'now' values", () => {
    const c = parsed({ quantity: "2", watts: "100", fullPowerPercent: "60", hours: "10", days: "30", hours2: "8" });
    expect(c.after).toEqual({ quantity: 2, watts: 100, fullPowerPercent: 60, days: 30, hours: { kind: "total", total: 800n } });
  });

  it("every 'after' value can change: quantity, watts, share, hours and days", () => {
    const c = parsed({ quantity: "1", watts: "2000", hours: "8", days: "30", quantity2: "1", watts2: "1200", fullPowerPercent2: "70", hours2: "6", days2: "20" });
    expect(c.after).toEqual({ quantity: 1, watts: 1200, fullPowerPercent: 70, days: 20, hours: { kind: "total", total: 600n } });
  });

  it("a new appliance (0 now) and one switched off (0 after) are allowed", () => {
    expect(parsed({ quantity: "0", watts: "100", hours: "5", days: "30", quantity2: "1" }).now.quantity).toBe(0);
    expect(parsed({ quantity: "1", watts: "100", hours: "5", days: "30", quantity2: "0" }).after.quantity).toBe(0);
  });

  it("the watts must be typed (no invented examples)", () => {
    expect(errs({ quantity: "1", hours: "5", days: "30" })).toEqual({ "now.watts": "Type the watts from the appliance's label or manual, from 1 to 20,000." });
    expect(errs({ quantity: "1", watts: "0", hours: "5", days: "30" })).toHaveProperty("now.watts");
    expect(errs({ quantity: "1", watts: "20001", hours: "5", days: "30" })).toHaveProperty("now.watts");
  });

  it("impossible hours are rejected: more than 24, negative, not a number", () => {
    for (const hours of ["24.01", "25", "-1", "abc", "1.234"]) {
      expect(errs({ quantity: "1", watts: "100", hours, days: "30" })).toEqual({ "now.hours": "Hours a day must be from 0 to 24, e.g. 8 or 7.5." });
    }
    expect(errs({ quantity: "1", watts: "100", hours: "5", days: "30", hours2: "30" })).toHaveProperty("after.hours");
    expect(parsed({ quantity: "1", watts: "100", hours: "24", days: "30" }).now.hours).toEqual({ kind: "total", total: 2400n });
  });

  it("time of use: peak plus off-peak at most 24 hours a day, for now and after", () => {
    expect(errs({ quantity: "1", watts: "100", peak: "12", offPeak: "12.5", days: "30" }, tou)).toEqual({
      "now.offPeak": "Peak and off-peak hours together cannot be more than 24 a day.",
    });
    expect(errs({ quantity: "1", watts: "100", peak: "4", offPeak: "8", days: "30", offPeak2: "21" }, tou)).toEqual({
      "after.offPeak": "Peak and off-peak hours together cannot be more than 24 a day.",
    });
    expect(parsed({ quantity: "1", watts: "100", peak: "12", offPeak: "12", days: "30" }, tou).now.hours).toEqual({ kind: "time_of_use", peak: 1200n, offPeak: 1200n });
  });

  it("days from 0 to the days in the period; quantity from 0 to 100; share from 1 to 100", () => {
    expect(errs({ quantity: "1", watts: "100", hours: "5", days: "31" })).toHaveProperty("now.days");
    expect(errs({ quantity: "101", watts: "100", hours: "5", days: "30" })).toHaveProperty("now.quantity");
    expect(errs({ quantity: "1", watts: "100", fullPowerPercent: "0", hours: "5", days: "30" })).toHaveProperty("now.fullPowerPercent");
    expect(errs({ quantity: "1", watts: "100", fullPowerPercent: "101", hours: "5", days: "30" })).toHaveProperty("now.fullPowerPercent");
  });

  it("a name that is too long is rejected; a blank name becomes 'Appliance'", () => {
    expect(errs({ name: "x".repeat(41), quantity: "1", watts: "100", hours: "5", days: "30" })).toHaveProperty("name");
    expect(parsed({ quantity: "1", watts: "100", hours: "5", days: "30" }).name).toBe("Appliance");
  });
});

describe("before and after", () => {
  it("after = before − the appliance now + the appliance after", () => {
    const s = run(total("250"), { quantity: "2", watts: "100", hours: "10", days: "30", hours2: "8" });
    expect(s.scenarios).toEqual([
      { scenario: "bill", before: { kind: "total", total: "250.00" }, after: { kind: "total", total: "238.00" }, beforeTotal: "250.00", afterTotal: "238.00", changeTotal: "-12.00" },
    ]);
    expect(s.changeTotal).toBe("-12.00");
  });

  it("more use is shown as a positive change", () => {
    expect(run(total("250"), { quantity: "1", watts: "100", hours: "2", days: "30", hours2: "4" }).scenarios[0].changeTotal).toBe("6.00");
  });

  it("low, likely and high each move by the same units", () => {
    const s = run(range("200", "250", "300"), { quantity: "1", watts: "1000", hours: "2", days: "30", hours2: "1" });
    expect(s.scenarios.map((x) => [x.scenario, x.afterTotal])).toEqual([
      ["low", "170.00"],
      ["likely", "220.00"],
      ["high", "270.00"],
    ]);
  });

  it("savings can never exceed the starting units: the appliance must fit in the lowest figure", () => {
    const r = simulate(range("50", "100", "150"), parsed({ quantity: "1", watts: "2000", hours: "1", days: "30", hours2: "0" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.now).toMatch(/uses 60.00 units now, more than the 50.00 units of the low forecast/);
    // Exactly the whole figure is allowed: after = 0, never below.
    const s = run(total("60"), { quantity: "1", watts: "2000", hours: "1", days: "30", hours2: "0" });
    expect(s.scenarios[0].afterTotal).toBe("0.00");
  });

  it("time of use: checked per register, so peak savings cannot exceed the peak units", () => {
    const start: StartFigure[] = [{ scenario: "bill", units: { kind: "time_of_use", peak: "50", offPeak: "500" } }];
    const r = simulate(start, parsed({ quantity: "1", watts: "1000", peak: "2", offPeak: "0", days: "30", peak2: "0" }, tou));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.now).toMatch(/\(peak or off-peak\)/);
  });

  it("time of use: moving hours from peak to off-peak keeps the total", () => {
    const start: StartFigure[] = [{ scenario: "bill", units: { kind: "time_of_use", peak: "100", offPeak: "200" } }];
    const s = run(start, { quantity: "1", watts: "1000", peak: "3", offPeak: "2", days: "30", peak2: "1", offPeak2: "4" }, tou);
    expect(s.scenarios[0].after).toEqual({ kind: "time_of_use", peak: "40.00", offPeak: "260.00" });
    expect(s.change).toEqual({ kind: "time_of_use", peak: "-60.00", offPeak: "60.00" });
    expect(s.changeTotal).toBe("0.00");
  });
});

describe("slab limits, in either direction", () => {
  const slabs = { limits: [100, 200, 300, 400], method: "whole_slab" as const };
  const sc = (before: string, after: string, scenario: ScenarioResult["scenario"] = "bill"): ScenarioResult => ({
    scenario,
    before: { kind: "total", total: before },
    after: { kind: "total", total: after },
    beforeTotal: before,
    afterTotal: after,
    changeTotal: "0",
  });

  it("down: before above the limit, after at or below it", () => {
    expect(slabCrossings([sc("210.00", "200.00")], slabs, "unprotected")).toEqual([
      {
        scenario: "bill",
        limit: 200,
        direction: "down",
        text: "Drops to 200 units or below (210 → 200 units). With this tariff, at 200 units or below all the units are charged at the lower slab’s rate.",
      },
    ]);
  });

  it("up: before at or below the limit, after above it", () => {
    expect(slabCrossings([sc("200.00", "200.01")], slabs, "unprotected")).toEqual([
      expect.objectContaining({ limit: 200, direction: "up", text: "Goes above the 200-unit slab limit (200 → 200.01 units). With this tariff, above 200 units all the units are charged at the higher slab’s rate." }),
    ]);
  });

  it("staying inside a slab is not a crossing; crossing two limits lists both", () => {
    expect(slabCrossings([sc("250.00", "201.00")], slabs, "unprotected")).toEqual([]);
    expect(slabCrossings([sc("90.00", "310.00")], slabs, "unprotected").map((c) => c.limit)).toEqual([100, 200, 300]);
  });

  it("telescopic slabs are worded for telescopic billing", () => {
    const t = slabCrossings([sc("90.00", "110.00")], { limits: [100, 200], method: "telescopic" }, "protected");
    expect(t[0].text).toMatch(/above 100 units the units above 100 are charged at the higher slab’s rate/);
  });

  it("each forecast figure is checked on its own", () => {
    const c = slabCrossings([sc("190.00", "170.00", "low"), sc("210.00", "190.00", "likely"), sc("230.00", "210.00", "high")], slabs, "unprotected");
    expect(c.map((x) => [x.scenario, x.limit, x.direction])).toEqual([["likely", 200, "down"]]);
  });

  it("protected: the 200 limit is left to the status note; no slabs (time of use, no tariff): nothing", () => {
    expect(slabCrossings([sc("190.00", "210.00")], { limits: [100, 200], method: "telescopic" }, "protected")).toEqual([]);
    expect(slabCrossings([sc("190.00", "210.00")], null, "unprotected")).toEqual([]);
  });
});

describe("status is kept", () => {
  const sc = (before: string, after: string): ScenarioResult => ({
    scenario: "bill",
    before: { kind: "total", total: before },
    after: { kind: "total", total: after },
    beforeTotal: before,
    afterTotal: after,
    changeTotal: "0",
  });

  it("unprotected falling to 200 or less: one month does not restore protected status", () => {
    const notes = statusNotes([sc("230.00", "190.00")], "unprotected");
    expect(notes).toEqual([
      "Using 200 units or less for one month does not make you protected. Protected status is for homes using 200 units or less a month, every month for the past 6 months. This estimate keeps your status: unprotected.",
    ]);
  });

  it("falling to 100 or less: one month does not give lifeline", () => {
    expect(statusNotes([sc("130.00", "95.00")], "protected")).toEqual([
      "One month at 100 units or less does not give lifeline status. Lifeline status is for single-phase homes up to 1 kW using 100 units or less, this month and in each of the last 12 months. This estimate keeps your current status.",
    ]);
  });

  it("protected going above 200: the existing estimate rule (unprotected rates for the month)", () => {
    expect(statusNotes([sc("190.00", "210.00")], "protected")[0]).toMatch(/^Above 200 units, this estimate uses unprotected rates/);
    expect(statusNotes([sc("210.00", "190.00")], "protected")).toEqual(["At 200 units or below, the estimate uses your protected rates again. Your status is kept as protected."]);
  });

  it("lifeline going above 100: no estimate for that figure", () => {
    expect(statusNotes([sc("90.00", "120.00")], "lifeline")).toEqual([
      "Lifeline status covers up to 100 units a month. Above that, no estimate is shown, so the rupees for that figure are left out.",
    ]);
  });

  it("more use, or no confirmed status: no status note", () => {
    expect(statusNotes([sc("150.00", "180.00")], "unprotected")).toEqual([]);
    expect(statusNotes([sc("230.00", "190.00")], null)).toEqual([]);
  });
});
