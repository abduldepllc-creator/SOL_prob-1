import { describe, expect, it } from "vitest";

import type { Repositories } from "@/data/repositories";
import { DEMO_ACCOUNTS } from "@/data/mock/demo-accounts";
import { createMockFileStorage } from "@/data/storage/mock-file-storage";
import type { ReadingValue } from "@/domain/readings/types";
import { createBillService } from "@/services/bill-service";
import { createBudgetService } from "@/services/budget-service";
import { createConnectionService } from "@/services/connection-service";
import { createDocumentService } from "@/services/document-service";
import { createEstimateService, type ForecastView } from "@/services/estimate-service";

import { createTestContext } from "../../support/test-repositories";

// SYNTHETIC tariff data and made-up readings only.
const [demo, neighbour] = DEMO_ACCOUNTS;
const HOME = "e0000000-0000-4000-8000-000000000001";

async function setup(options: { tou?: boolean; noApprovedTariff?: boolean; wrapMeters?: (repos: Repositories) => Repositories["meters"] } = {}) {
  const ctx = createTestContext();
  let repos: Repositories = options.wrapMeters ? { ...ctx.repos, meters: options.wrapMeters(ctx.repos) } : ctx.repos;
  if (options.noApprovedTariff) {
    // Only draft versions: as if no tariff had been approved yet.
    repos = { ...repos, tariffs: { loadForProvider: async (id) => ({ ...(await ctx.repos.tariffs.loadForProvider(id)), versions: (await ctx.repos.tariffs.loadForProvider(id)).versions.filter((v) => v.status !== "approved") }) } };
  }
  const connections = createConnectionService({ repos: ctx.repos, protector: ctx.protector });
  const files = createMockFileStorage({ mode: "memory", root: ".data/test-uploads" });
  const documents = createDocumentService({ repos: ctx.repos, files, logger: { error: () => undefined, warn: () => undefined } });
  const bills = createBillService({ repos: ctx.repos, protector: ctx.protector, documents });
  const estimates = createEstimateService({ repos, now: () => Date.parse("2026-12-24T12:00:00+05:00"), isProduction: () => false });
  const budgets = createBudgetService({ repos, estimates });
  const created = await connections.create(demo.id, {
    nickname: options.tou ? "Big house" : "Flat",
    providerId: "b1000000-0000-4000-8000-000000000001",
    tariffCategoryId: "c1000000-0000-4000-8000-000000000001",
    referenceNumber: options.tou ? "05 12345 6789066 U" : "05 12345 6789055 U",
    meterType: options.tou ? "three_phase" : "single_phase",
    meteringMode: options.tou ? "time_of_use" : "standard",
    sanctionedLoadKw: options.tou ? "6" : "2",
    meterMultiplier: "",
    status: "active",
    residentialStatus: "unprotected",
  });
  if (!created.ok) throw new Error(JSON.stringify(created.error));
  const connectionId = created.value.id;
  const meterId = created.value.meter!.id;
  let seq = 0;
  const reading = async (date: string, values: ReadingValue[] | string) => {
    const r = await ctx.repos.readings.create(demo.id, {
      id: `f1000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`,
      connectionId,
      meterId,
      readAt: `${date}T09:00:00+05:00`,
      kind: "regular",
      source: "manual_entry",
      status: "confirmed",
      supersedesId: null,
      correctionReason: null,
      notes: null,
      values: typeof values === "string" ? [{ register: "total", value: values, rolledOver: false, dialDigits: null }] : values,
    });
    if (!r.ok) throw new Error(JSON.stringify(r.error));
  };
  const bill = async (readingDate: string, registers: Record<string, { previousReading: string; currentReading: string }>, unitsBilled?: string) => {
    const b = await bills.create(demo.id, { connectionId, billingMonth: readingDate.slice(0, 7), readingDate, unitsBilled, amountPayablePaisa: "1,000", registers, lineItems: [] });
    if (!b.ok) throw new Error(JSON.stringify(b.error));
  };
  return { ...ctx, estimates, budgets, connectionId, meterId, reading, bill };
}

const forecastOf = (v: ForecastView) => {
  if (v.forecast?.status !== "forecast") throw new Error(`no forecast: ${JSON.stringify(v.forecast ?? v.cycle.state)}`);
  return v.forecast;
};
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};
const energySlab = (v: ForecastView, i: number) => {
  const o = v.charges![i].outcome;
  return o.status === "estimated" ? o.estimates[0].lines.find((l) => l.kind === "energy")!.label : o.reason;
};

describe("forecast service: no data and too little data", () => {
  it("no reading after the cycle start: no forecast, says which reading is needed", async () => {
    const t = await setup();
    await t.bill("2026-11-24", { total: { previousReading: "", currentReading: "1000" } });
    const v = value(await t.estimates.forecastCycle(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    expect(v.cycle.state).toBe("needs_reading");
    expect(v.forecast).toMatchObject({ status: "insufficient", reason: "no_reading", readingNeededOn: "2026-12-01" });
    expect(v.charges).toBeNull();
  });

  it("3 days measured and no earlier usage: too little data, no charges", async () => {
    const t = await setup();
    await t.bill("2026-11-24", { total: { previousReading: "", currentReading: "1000" } });
    await t.reading("2026-11-27", "1030");
    const v = value(await t.estimates.forecastCycle(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    expect(v.forecast).toMatchObject({ status: "insufficient", reason: "too_few_days", daysMeasured: 3, readingNeededOn: "2026-12-01" });
    expect(v.charges).toBeNull();
  });

  it("the same 3 days are enough once earlier usage is recorded (readings before the cycle)", async () => {
    const t = await setup();
    await t.reading("2026-09-25", "400");
    await t.reading("2026-10-25", "700");
    await t.bill("2026-11-24", { total: { previousReading: "700", currentReading: "1000" } }, "300");
    await t.reading("2026-11-27", "1030");
    const f = forecastOf(value(await t.estimates.forecastCycle(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" })));
    expect(f.rates.recent?.unitsPerDay).toBeCloseTo(10, 5);
    expect(f.likely).toBe(300); // 30 so far + 27 days × 10 a day
  });

  it("no confirmed next reading date: asks for it first", async () => {
    const t = await setup();
    await t.bill("2026-11-24", { total: { previousReading: "", currentReading: "1000" } });
    await t.reading("2026-12-08", "1098");
    const v = value(await t.estimates.forecastCycle(demo.id, t.connectionId));
    expect(v.cycle.state).toBe("needs_next_date");
    expect(v.forecast).toBeNull();
  });
});

describe("forecast service: units first, then charges per scenario", () => {
  it("prices low, likely and high separately: a range across 200 units lands in different slabs, with a neutral note", async () => {
    const t = await setup();
    await t.bill("2026-11-24", { total: { previousReading: "", currentReading: "1000" } });
    await t.reading("2026-12-08", "1098"); // 98 units in 14 days: 7 a day
    const v = value(await t.estimates.forecastCycle(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    const f = forecastOf(v);
    expect([f.low, f.likely, f.high]).toEqual([174, 210, 246]);
    expect(v.charges!.map((c) => c.scenario)).toEqual(["low", "likely", "high"]);
    expect(energySlab(v, 0)).toBe("Energy (101–200 units)");
    expect(energySlab(v, 1)).toBe("Energy (201–300 units)");
    expect(energySlab(v, 2)).toBe("Energy (201–300 units)");
    const totals = v.charges!.map((c) => (c.outcome.status === "estimated" ? c.outcome.estimates[0].chargesBeforeTaxesPaisa : null));
    // 174 × 6.00 + 2 kW × 80 + QTA; 210 × 7.00 + 2 × 90 + QTA: the slab jump is larger than the units alone.
    expect(totals).toEqual([174 * 600 + 16_000 + 174 * 50, 210 * 700 + 18_000 + 210 * 50, 246 * 700 + 18_000 + 246 * 50]);
    expect(v.warnings).toEqual([expect.stringMatching(/The next slab starts above 200 units; with this tariff, above 200 units all the cycle’s units/)]);
    // The latest reading is 16 days old on 24 Dec: the confidence says so.
    expect(f.confidence.details.join(" ")).toMatch(/16 days old/);
    // Not included is part of every outcome, so the page can keep it visible.
    expect(v.charges![1].outcome).toMatchObject({ status: "estimated", notIncluded: expect.arrayContaining([expect.objectContaining({ code: "ELECTRICITY_DUTY" })]) });
  });

  it("without an approved tariff, shows the units forecast only", async () => {
    const t = await setup({ noApprovedTariff: true });
    await t.bill("2026-11-24", { total: { previousReading: "", currentReading: "1000" } });
    await t.reading("2026-12-08", "1098");
    const v = value(await t.estimates.forecastCycle(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    expect(forecastOf(v).likely).toBe(210);
    expect(v.warnings).toEqual([]);
    expect(v.charges!.every((c) => c.outcome.status === "unavailable" && c.outcome.reason === "no_approved_tariff")).toBe(true);
  });

  it("time of use: the forecast total is split by the peak share so far, and priced on peak and off-peak rates", async () => {
    const t = await setup({ tou: true });
    const tou = (peak: string, offPeak: string): ReadingValue[] => [
      { register: "peak", value: peak, rolledOver: false, dialDigits: null },
      { register: "off_peak", value: offPeak, rolledOver: false, dialDigits: null },
    ];
    await t.bill("2026-11-24", { peak: { previousReading: "", currentReading: "100" }, off_peak: { previousReading: "", currentReading: "500" } });
    await t.reading("2026-12-08", tou("128", "584")); // 28 peak + 84 off-peak in 14 days
    const v = value(await t.estimates.forecastCycle(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    const likely = v.charges![1];
    expect(likely.totalUnits).toBe(240);
    expect(likely.units).toEqual({ kind: "time_of_use", peak: "60", offPeak: "180" });
    expect(likely.outcome.status).toBe("estimated");
    expect(v.warnings).toEqual([]);
  });

  it("a meter replaced after the cycle start: no forecast for this cycle", async () => {
    const t = await setup({
      wrapMeters: (repos) => ({
        ...repos.meters,
        listByConnection: async (u, c) => (await repos.meters.listByConnection(u, c)).map((m) => ({ ...m, installedAt: "2026-12-01" })),
      }),
    });
    await t.bill("2026-11-24", { total: { previousReading: "", currentReading: "1000" } });
    await t.reading("2026-12-08", "40");
    const v = value(await t.estimates.forecastCycle(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    expect(v.cycle.state).toBe("meter_changed");
    expect(v.forecast).toBeNull();
  });

  it("the demo Home: its usage before the cycle includes the old meter's readings (meter replaced 70 days before seeding)", async () => {
    const t = await setup();
    const v = value(await t.estimates.forecastCycle(demo.id, HOME, { nextReadingDate: "2026-12-24" }));
    expect(v.cycle.state).toBe("estimate");
    expect(forecastOf(v).rates.recent).not.toBeNull();
  });

  it("another user's connection is not found", async () => {
    const t = await setup();
    expect(await t.estimates.forecastCycle(neighbour.id, t.connectionId, { nextReadingDate: "2026-12-24" })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });
});

describe("budget service: units per billing cycle", () => {
  async function withCycle() {
    const t = await setup();
    await t.bill("2026-11-24", { total: { previousReading: "", currentReading: "1000" } });
    await t.reading("2026-12-08", "1098");
    return t;
  }

  it("sets one active budget per connection; changing it updates the same budget", async () => {
    const t = await withCycle();
    const first = value(await t.budgets.set(demo.id, t.connectionId, "250"));
    const second = value(await t.budgets.set(demo.id, t.connectionId, "1,200.5"));
    expect(second).toMatchObject({ id: first.id, units: "1200.50", status: "active" });
  });

  it("shows used so far, the forecast against the budget, days left and daily units to stay within", async () => {
    const t = await withCycle();
    await t.budgets.set(demo.id, t.connectionId, "230");
    const v = value(await t.budgets.view(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    // Forecast 174–246, likely 210: within 230 likely, but the high figure is above it.
    expect(v.status).toMatchObject({ state: "may_go_over", usedSoFar: 98, remaining: 132, daysLeft: 16, dailyAllowance: 8.25, usedPerDay: 7 });
    await t.budgets.set(demo.id, t.connectionId, "250");
    expect(value(await t.budgets.view(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" })).status?.state).toBe("on_track");
  });

  it("an already exceeded budget: says it cannot be met and gives the closest realistic target", async () => {
    const t = await withCycle();
    await t.budgets.set(demo.id, t.connectionId, "80");
    const v = value(await t.budgets.view(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    expect(v.status).toMatchObject({ state: "exceeded", closestTarget: 174, dailyAllowance: null });
  });

  it("a budget the low forecast is already above: out of reach this cycle, with a realistic target", async () => {
    const t = await withCycle();
    await t.budgets.set(demo.id, t.connectionId, "150");
    const v = value(await t.budgets.view(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    expect(v.status).toMatchObject({ state: "cannot_meet", closestTarget: 174 });
  });

  it("without a forecast yet, still shows the budget left and the daily allowance", async () => {
    const t = await setup();
    await t.bill("2026-11-24", { total: { previousReading: "", currentReading: "1000" } });
    await t.reading("2026-11-27", "1030");
    await t.budgets.set(demo.id, t.connectionId, "300");
    const v = value(await t.budgets.view(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    expect(v.status).toMatchObject({ state: "no_forecast", remaining: 270, daysLeft: 27, dailyAllowance: 10 });
  });

  it("validates the units and refuses rupee-looking or out-of-range values", async () => {
    const t = await withCycle();
    for (const bad of ["", "0", "-5", "abc", "Rs 500", "100001", "1.234"]) {
      expect(await t.budgets.set(demo.id, t.connectionId, bad)).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    }
  });

  it("ends a budget (kept as history) and allows a new one", async () => {
    const t = await withCycle();
    const first = value(await t.budgets.set(demo.id, t.connectionId, "250"));
    expect(value(await t.budgets.end(demo.id, t.connectionId))).toMatchObject({ id: first.id, status: "ended" });
    expect(value(await t.budgets.view(demo.id, t.connectionId)).budget).toBeNull();
    expect(await t.budgets.end(demo.id, t.connectionId)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(value(await t.budgets.set(demo.id, t.connectionId, "300")).id).not.toBe(first.id);
  });

  it("another user cannot see, set or end the budget: not found", async () => {
    const t = await withCycle();
    await t.budgets.set(demo.id, t.connectionId, "250");
    expect(await t.budgets.view(neighbour.id, t.connectionId)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await t.budgets.set(neighbour.id, t.connectionId, "10")).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await t.budgets.end(neighbour.id, t.connectionId)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await t.budgets.set(demo.id, "not-a-uuid", "10")).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await t.repos.budgets.getActive(neighbour.id, t.connectionId)).toBeNull();
  });
});
