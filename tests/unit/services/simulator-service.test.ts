import { describe, expect, it } from "vitest";

import type { Repositories } from "@/data/repositories";
import { DEMO_ACCOUNTS } from "@/data/mock/demo-accounts";
import { createMockFileStorage } from "@/data/storage/mock-file-storage";
import type { RawChange } from "@/domain/simulator/simulate";
import { createBillService } from "@/services/bill-service";
import { createConnectionService } from "@/services/connection-service";
import { createDocumentService } from "@/services/document-service";
import { createEstimateService } from "@/services/estimate-service";
import { createSimulatorService, type SimulatorView } from "@/services/simulator-service";

import { createTestContext } from "../../support/test-repositories";

// SYNTHETIC tariff data (round, obviously fake rates) and made-up bills only.
const [demo, neighbour] = DEMO_ACCOUNTS;

type Status = "unprotected" | "protected" | "lifeline" | null;
async function setup(options: { tou?: boolean; status?: Status; noApprovedTariff?: boolean; isProduction?: boolean; loadKw?: string } = {}) {
  const ctx = createTestContext();
  let repos: Repositories = ctx.repos;
  if (options.noApprovedTariff) {
    repos = {
      ...repos,
      tariffs: {
        loadForProvider: async (id) => {
          const d = await ctx.repos.tariffs.loadForProvider(id);
          return { ...d, versions: d.versions.filter((v) => v.status !== "approved") };
        },
      },
    };
  }
  const connections = createConnectionService({ repos: ctx.repos, protector: ctx.protector });
  const files = createMockFileStorage({ mode: "memory", root: ".data/test-uploads" });
  const documents = createDocumentService({ repos: ctx.repos, files, logger: { error: () => undefined, warn: () => undefined } });
  const bills = createBillService({ repos: ctx.repos, protector: ctx.protector, documents });
  const isProduction = () => options.isProduction ?? false;
  const estimates = createEstimateService({ repos, now: () => Date.parse("2026-12-24T12:00:00+05:00"), isProduction });
  const simulator = createSimulatorService({ repos, estimates, isProduction });
  const created = await connections.create(demo.id, {
    nickname: options.tou ? "Big house" : "Flat",
    providerId: "b1000000-0000-4000-8000-000000000001",
    tariffCategoryId: "c1000000-0000-4000-8000-000000000001",
    referenceNumber: options.tou ? "05 12345 6789066 U" : "05 12345 6789055 U",
    meterType: options.tou ? "three_phase" : "single_phase",
    meteringMode: options.tou ? "time_of_use" : "standard",
    sanctionedLoadKw: options.loadKw ?? (options.tou ? "6" : "2"),
    meterMultiplier: "",
    status: "active",
    residentialStatus: options.status === undefined ? "unprotected" : (options.status ?? ""),
  });
  if (!created.ok) throw new Error(JSON.stringify(created.error));
  const connectionId = created.value.id;
  const bill = async (readingDate: string, registers: Record<string, { previousReading: string; currentReading: string }>, unitsBilled?: string) => {
    const b = await bills.create(demo.id, { connectionId, billingMonth: readingDate.slice(0, 7), readingDate, unitsBilled, amountPayablePaisa: "1,000", registers, lineItems: [] });
    if (!b.ok) throw new Error(JSON.stringify(b.error));
    return b.value.id;
  };
  /** Two bills: October sets the start date (25 Oct → 24 Nov = 30 days); November gives the units. */
  const twoBills = async (units: number) => {
    await bill("2026-10-25", { total: { previousReading: "500", currentReading: "1000" } }, "500");
    return bill("2026-11-24", { total: { previousReading: "1000", currentReading: String(1000 + units) } }, String(units));
  };
  const run = async (change: RawChange | null, user = demo.id) => {
    const r = await simulator.view(user, { connectionId, change });
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return r.value;
  };
  return { ctx, bills, estimates, simulator, connectionId, bill, twoBills, run };
}

const ok = (v: SimulatorView) => {
  if (v.result?.status !== "ok") throw new Error(`not ok: ${JSON.stringify(v.result ?? v.noStart)}`);
  return v.result;
};
const errors = (v: SimulatorView) => {
  if (v.result?.status !== "invalid") throw new Error(`expected errors: ${JSON.stringify(v.result)}`);
  return v.result.errors;
};
const rupees = (v: SimulatorView, scenario = "bill") => {
  const m = ok(v).money.find((x) => x.scenario === scenario)!;
  if (m.status !== "rupees") throw new Error(`units only: ${m.reason}`);
  return m.versions[0];
};

// ---------------------------------------------------------------------------
// Worked examples (check them by hand; also written out in docs/phase-4-plan.md)
// Synthetic November 2026 rates, unprotected, 2 kW: whole slab 101–200 Rs 6, 201–300 Rs 7; fixed Rs 80 or Rs 90 per kW
// (by slab); quarterly adjustment Rs 0.50 a unit. Time of use: peak Rs 12, off-peak Rs 10.
// ---------------------------------------------------------------------------

describe("worked example A: a change inside a slab", () => {
  it("2 fans of 100 W, 10 → 8 hours a day for 30 days: 250 → 238 units, Rs 2,055 → Rs 1,965, Rs 90 lower", async () => {
    const t = await setup();
    await t.twoBills(250);
    const v = await t.run({ name: "Ceiling fan", quantity: "2", watts: "100", hours: "10", days: "30", hours2: "8" });
    const r = ok(v);
    expect(v.start).toMatchObject({ source: "bill", maxDays: 30, period: { start: "2026-10-25", end: "2026-11-24" } });
    expect(v.start!.whyBill).toMatch(/There is no forecast for this cycle yet/);
    // 2 × 100 W × 10 h × 30 days ÷ 1000 = 60 units now; 2 × 100 × 8 × 30 ÷ 1000 = 48 after.
    expect(r.simulation.applianceNow).toEqual({ kind: "total", total: "60.00" });
    expect(r.simulation.applianceAfter).toEqual({ kind: "total", total: "48.00" });
    expect(r.simulation.scenarios[0]).toMatchObject({ beforeTotal: "250.00", afterTotal: "238.00", changeTotal: "-12.00" });
    // Before: 250 × 7 + 2 × 90 + 250 × 0.50 = 1,750 + 180 + 125 = 2,055. After: 238 × 7 + 180 + 119 = 1,965.
    expect(rupees(v)).toEqual({ code: "SYNTHETIC-B", beforePaisa: 205500, afterPaisa: 196500, savingPaisa: 9000, atLeast: false, carriedForward: false });
    expect(r.crossings).toEqual([]);
    expect(v.peakHours).toBeNull(); // not a time-of-use meter
  });
});

describe("worked example B: a change that crosses a slab limit", () => {
  it("1 AC of 1,500 W, 1 hour less a day for 30 days: 210 → 165 units, Rs 1,755 → Rs 1,232.50, Rs 522.50 lower", async () => {
    const t = await setup();
    await t.twoBills(210);
    const v = await t.run({ name: "AC", quantity: "1", watts: "1500", hours: "2", days: "30", hours2: "1" });
    const r = ok(v);
    // 1,500 W × 1 hour × 30 days ÷ 1000 = 45 units less.
    expect(r.simulation.changeTotal).toBe("-45.00");
    expect(r.simulation.scenarios[0]).toMatchObject({ beforeTotal: "210.00", afterTotal: "165.00" });
    // Before: 210 × 7 + 2 × 90 + 105 = 1,755. After: 165 × 6 + 2 × 80 + 82.50 = 1,232.50.
    expect(rupees(v)).toEqual({ code: "SYNTHETIC-B", beforePaisa: 175500, afterPaisa: 123250, savingPaisa: 52250, atLeast: false, carriedForward: false });
    // Never units × rate: 45 × Rs 7 would be Rs 315.
    expect(rupees(v).savingPaisa).not.toBe(45 * 700);
    expect(r.crossings).toEqual([
      expect.objectContaining({ limit: 200, direction: "down", text: expect.stringMatching(/^Drops to 200 units or below \(210 → 165 units\)/) }),
    ]);
    // Status kept: one month at 200 or less does not make the home protected.
    expect(r.notes.join(" ")).toMatch(/does not make you protected.*keeps your status: unprotected/);
  });

  it("the other way: more use crosses the limit upwards", async () => {
    const t = await setup();
    await t.twoBills(165);
    const r = ok(await t.run({ name: "AC", quantity: "1", watts: "1500", hours: "1", days: "30", hours2: "2" }));
    expect(r.crossings).toEqual([expect.objectContaining({ limit: 200, direction: "up", text: expect.stringMatching(/^Goes above the 200-unit slab limit \(165 → 210 units\)/) })]);
  });
});

describe("worked example C: a time-of-use home", () => {
  it("1 AC of 1,000 W moved from 3 peak + 2 off-peak hours to 1 peak + 4 off-peak: the same 300 units, Rs 120 lower", async () => {
    const t = await setup({ tou: true });
    await t.bill("2026-10-25", { peak: { previousReading: "100", currentReading: "200" }, off_peak: { previousReading: "300", currentReading: "500" } });
    await t.bill("2026-11-24", { peak: { previousReading: "200", currentReading: "300" }, off_peak: { previousReading: "500", currentReading: "700" } });
    const v = await t.run({ name: "AC", quantity: "1", watts: "1000", peak: "3", offPeak: "2", days: "30", peak2: "1", offPeak2: "4" });
    const r = ok(v);
    // Peak: 1,000 × 3 × 30 ÷ 1000 = 90 now, 30 after. Off-peak: 60 now, 120 after.
    expect(r.simulation.applianceNow).toEqual({ kind: "time_of_use", peak: "90.00", offPeak: "60.00" });
    expect(r.simulation.applianceAfter).toEqual({ kind: "time_of_use", peak: "30.00", offPeak: "120.00" });
    expect(r.simulation.scenarios[0]).toMatchObject({
      before: { kind: "time_of_use", peak: "100.00", offPeak: "200.00" },
      after: { kind: "time_of_use", peak: "40.00", offPeak: "260.00" },
      changeTotal: "0.00",
    });
    // Energy before: 100 × 12 + 200 × 10 = 3,200; after: 40 × 12 + 260 × 10 = 3,080. The fixed charge and the
    // adjustment (300 × 0.50) are the same before and after, so the estimate is Rs 120 lower.
    expect(rupees(v).savingPaisa).toBe(12000);
    // Without an MDI the time-of-use fixed charge is a minimum ("at least"), the same before and after.
    expect(rupees(v).atLeast).toBe(true);
    // The provider's sourced peak hours for the period's months (25 Oct to 24 Nov): information only.
    expect(v.peakHours?.periods).toEqual([{ months: "Sep–Nov", hours: "6 PM to 10 PM" }]);
    expect(r.crossings).toEqual([]); // time-of-use rates have no slabs
  });

  it("asks for peak and off-peak hours separately, and rejects more than 24 together", async () => {
    const t = await setup({ tou: true });
    await t.bill("2026-10-25", { peak: { previousReading: "100", currentReading: "200" }, off_peak: { previousReading: "300", currentReading: "500" } });
    await t.bill("2026-11-24", { peak: { previousReading: "200", currentReading: "300" }, off_peak: { previousReading: "500", currentReading: "700" } });
    expect(errors(await t.run({ quantity: "1", watts: "100", hours: "5", days: "30" }))).toMatchObject({ "now.peak": expect.any(String), "now.offPeak": expect.any(String) });
    expect(errors(await t.run({ quantity: "1", watts: "100", peak: "10", offPeak: "15", days: "30" }))).toEqual({
      "now.offPeak": "Peak and off-peak hours together cannot be more than 24 a day.",
    });
  });
});

describe("starting point", () => {
  it("uses this cycle's forecast (low, likely and high) when there is one", async () => {
    const t = await setup();
    await t.bill("2026-10-24", { total: { previousReading: "700", currentReading: "1000" } }, "300");
    await t.bill("2026-11-24", { total: { previousReading: "1000", currentReading: "1300" } }, "300");
    await t.ctx.repos.readings.create(demo.id, {
      id: "f1000000-0000-4000-8000-000000000001",
      connectionId: t.connectionId,
      meterId: (await t.ctx.repos.meters.listByConnection(demo.id, t.connectionId))[0].id,
      readAt: "2026-12-14T09:00:00+05:00",
      kind: "regular",
      source: "manual_entry",
      status: "confirmed",
      supersedesId: null,
      correctionReason: null,
      notes: null,
      values: [{ register: "total", value: "1500", rolledOver: false, dialDigits: null }],
    });
    const saved = await t.estimates.saveNextReadingDate(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" });
    expect(saved.ok).toBe(true);
    const v = await t.run({ name: "Fan", quantity: "1", watts: "100", hours: "10", days: "30", hours2: "0" });
    expect(v.start).toMatchObject({ source: "forecast", whyBill: null, bill: null, maxDays: 30, period: { start: "2026-11-24", end: "2026-12-24" } });
    const r = ok(v);
    expect(r.simulation.scenarios.map((s) => s.scenario)).toEqual(["low", "likely", "high"]);
    for (const s of r.simulation.scenarios) expect(Number(s.changeTotal)).toBe(-30);
    expect(r.money.map((m) => m.status)).toEqual(["rupees", "rupees", "rupees"]);
  });

  it("without a forecast, uses the last bill and says which one", async () => {
    const t = await setup();
    const id = await t.twoBills(250);
    const v = await t.run(null);
    expect(v.start).toMatchObject({ source: "bill", bill: { id, billingMonth: "2026-11" } });
    expect(v.result).toBeNull();
  });

  it("no forecast and no usable bill: says what to add", async () => {
    const t = await setup();
    const v = await t.run({ quantity: "1", watts: "100", hours: "1", days: "1" });
    expect(v.start).toBeNull();
    expect(v.noStart).toMatch(/Add your last bill, or a reading/);
    expect(v.result).toBeNull();
  });

  it("days cannot be more than the days of the starting period", async () => {
    const t = await setup();
    await t.twoBills(250);
    expect(errors(await t.run({ quantity: "1", watts: "100", hours: "1", days: "31" }))).toEqual({ "now.days": "Enter days from 0 to 30 (the days in this billing period)." });
  });
});

describe("units only, and why", () => {
  it("no approved tariff: units only, with the reason", async () => {
    const t = await setup({ noApprovedTariff: true });
    await t.twoBills(250);
    const r = ok(await t.run({ quantity: "2", watts: "100", hours: "10", days: "30", hours2: "8" }));
    expect(r.simulation.scenarios[0].afterTotal).toBe("238.00");
    expect(r.money).toEqual([{ scenario: "bill", status: "units_only", reason: expect.stringMatching(/approved/i) }]);
  });

  it("an estimate refusal (status not confirmed): units only, with the engine's reason", async () => {
    const t = await setup({ status: null });
    await t.twoBills(250);
    const r = ok(await t.run({ quantity: "2", watts: "100", hours: "10", days: "30", hours2: "8" }));
    expect(r.money[0]).toMatchObject({ status: "units_only" });
    expect(r.notes).toEqual([]);
  });

  it("lifeline: above 100 units after the change, no estimate for that figure", async () => {
    const t = await setup({ status: "lifeline", loadKw: "1" });
    await t.twoBills(90);
    const r = ok(await t.run({ quantity: "1", watts: "1000", hours: "0", days: "30", hours2: "1" }));
    expect(r.simulation.scenarios[0].afterTotal).toBe("120.00");
    expect(r.money[0]).toMatchObject({ status: "units_only", reason: expect.stringMatching(/^After the change: /) });
    expect(r.notes.join(" ")).toMatch(/Lifeline status covers up to 100 units/);
  });

  it("synthetic tariffs are never priced in production: units only", async () => {
    const t = await setup({ isProduction: true });
    await t.twoBills(250);
    const r = ok(await t.run({ quantity: "2", watts: "100", hours: "10", days: "30", hours2: "8" }));
    expect(r.money[0].status).toBe("units_only");
    expect(r.crossings).toEqual([]);
  });

  it("the bill before is missing: the period is unknown, so units only", async () => {
    const t = await setup();
    await t.bill("2026-11-24", { total: { previousReading: "1000", currentReading: "1250" } }, "250");
    const v = await t.run({ quantity: "2", watts: "100", hours: "10", days: "30", hours2: "8" });
    expect(v.start).toMatchObject({ source: "bill", period: null, maxDays: 31 });
    expect(ok(v).money[0]).toMatchObject({ status: "units_only", reason: expect.stringMatching(/reading date of the bill before/) });
  });
});

describe("status is kept", () => {
  it("protected, going above 200: the existing rule (unprotected rates for the month)", async () => {
    const t = await setup({ status: "protected" });
    await t.twoBills(190);
    const r = ok(await t.run({ quantity: "1", watts: "1000", hours: "0", days: "30", hours2: "1" }));
    expect(r.simulation.scenarios[0].afterTotal).toBe("220.00");
    expect(r.notes.join(" ")).toMatch(/Above 200 units, this estimate uses unprotected rates/);
    expect(r.money[0].status).toBe("rupees");
  });

  it("unprotected, falling to 100 or less: neither protected nor lifeline", async () => {
    const t = await setup();
    await t.twoBills(150);
    const r = ok(await t.run({ quantity: "1", watts: "2000", hours: "1", days: "30", hours2: "0" }));
    expect(r.simulation.scenarios[0].afterTotal).toBe("90.00");
    const notes = r.notes.join(" ");
    expect(notes).toMatch(/does not make you protected/);
    expect(notes).toMatch(/does not give lifeline status/);
    // The estimate after the change still uses unprotected rates: 90 × 5 + 2 × 70 + 45 = 635.
    expect(rupees({ result: r } as SimulatorView).afterPaisa).toBe(63500);
  });
});

describe("savings cannot exceed the starting units", () => {
  it("an appliance using more than the whole bill is rejected", async () => {
    const t = await setup();
    await t.twoBills(100);
    const e = errors(await t.run({ quantity: "1", watts: "2000", hours: "2", days: "30", hours2: "0" }));
    expect(e.now).toMatch(/uses 120.00 units now, more than the 100.00 units of the bill/);
  });
});

describe("long periods", () => {
  it("a 31-day bill: the estimate bills 30 days' share and says the rest goes to the next bill", async () => {
    const t = await setup();
    await t.bill("2026-10-24", { total: { previousReading: "500", currentReading: "1000" } }, "500");
    await t.bill("2026-11-24", { total: { previousReading: "1000", currentReading: "1250" } }, "250");
    const v = await t.run({ quantity: "2", watts: "100", hours: "10", days: "30", hours2: "8" });
    expect(v.start!.maxDays).toBe(31);
    expect(rupees(v).carriedForward).toBe(true);
  });
});

describe("ownership", () => {
  it("another user's connection is not found", async () => {
    const t = await setup();
    await t.twoBills(250);
    const r = await t.simulator.view(neighbour.id, { connectionId: t.connectionId, change: null });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("NOT_FOUND");
    const bad = await t.simulator.view(demo.id, { connectionId: "not-a-uuid" });
    expect(!bad.ok && bad.error.code).toBe("NOT_FOUND");
  });

  it("signed out: refused", async () => {
    const t = await setup();
    const r = await t.simulator.view("", {});
    expect(!r.ok && r.error.code).toBe("UNAUTHENTICATED");
  });

  it("nothing is saved: the repositories are not written", async () => {
    const t = await setup();
    await t.twoBills(250);
    const before = JSON.stringify(await t.ctx.repos.bills.list(demo.id, { connectionId: t.connectionId }));
    await t.run({ quantity: "2", watts: "100", hours: "10", days: "30", hours2: "8" });
    expect(JSON.stringify(await t.ctx.repos.bills.list(demo.id, { connectionId: t.connectionId }))).toBe(before);
  });
});
