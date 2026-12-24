import { describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS } from "@/data/mock/demo-accounts";
import { syntheticTariffData } from "@/data/mock/synthetic-tariffs";
import { createMockFileStorage } from "@/data/storage/mock-file-storage";
import { addDays } from "@/domain/shared/time";
import { createBillService } from "@/services/bill-service";
import { createConnectionService } from "@/services/connection-service";
import { createDocumentService } from "@/services/document-service";
import { createEstimateService } from "@/services/estimate-service";

import { replaceVersion } from "../../support/tariff-replacement";
import { createTestContext } from "../../support/test-repositories";

// SYNTHETIC tariff data only (mock adapter). No real rate appears here.
const [demo, neighbour] = DEMO_ACCOUNTS;
const HOME = "e0000000-0000-4000-8000-000000000001";

async function setup(options: { tariffs?: ReturnType<typeof syntheticTariffData>; production?: boolean } = {}) {
  const ctx = createTestContext();
  const repos = options.tariffs ? { ...ctx.repos, tariffs: { loadForProvider: async () => structuredClone(options.tariffs!) } } : ctx.repos;
  const connections = createConnectionService({ repos: ctx.repos, protector: ctx.protector });
  const files = createMockFileStorage({ mode: "memory", root: ".data/test-uploads" });
  const documents = createDocumentService({ repos: ctx.repos, files, logger: { error: () => undefined, warn: () => undefined } });
  const bills = createBillService({ repos: ctx.repos, protector: ctx.protector, documents });
  const service = createEstimateService({ repos, now: () => Date.parse("2026-12-24T12:00:00+05:00"), isProduction: () => options.production ?? false });
  const created = await connections.create(demo.id, {
    nickname: "Flat",
    providerId: "b1000000-0000-4000-8000-000000000001",
    tariffCategoryId: "c1000000-0000-4000-8000-000000000001",
    referenceNumber: "05 12345 6789055 U",
    meterType: "single_phase",
    meteringMode: "standard",
    sanctionedLoadKw: "2",
    meterMultiplier: "",
    status: "active",
    residentialStatus: "unprotected",
  });
  if (!created.ok) throw new Error(JSON.stringify(created.error));
  const connectionId = created.value.id;
  const meterId = created.value.meter!.id;
  return { ...ctx, service, bills, connections, connectionId, meterId };
}

const request = (connectionId: string, meterId: string, overrides: Record<string, unknown> = {}) => ({
  connectionId,
  meterId,
  period: { start: "2026-11-24", end: "2026-12-24" },
  billingMonth: "2026-12",
  units: { kind: "total", total: "150" },
  ...overrides,
});

describe("estimate service", () => {
  it("estimates for the owner from approved (synthetic) tariffs only", async () => {
    const { service, connectionId, meterId } = await setup();
    const result = await service.estimate(demo.id, request(connectionId, meterId));
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.value.status).toBe("estimated");
    if (result.value.status !== "estimated") return;
    expect(result.value.estimates.map((e) => e.version.code)).toEqual(["SYNTHETIC-B"]);
    expect(result.value.estimates[0].chargesBeforeTaxesPaisa).toBe(113_500);
    expect(JSON.stringify(result.value)).not.toMatch(/DRAFT|99\.0/);
  });

  it("never estimates from unapproved tariffs, even if the repository returns them", async () => {
    const drafts = syntheticTariffData();
    drafts.versions = drafts.versions.filter((v) => v.status === "draft");
    const { service, connectionId, meterId } = await setup({ tariffs: drafts });
    const result = await service.estimate(demo.id, request(connectionId, meterId));
    expect(result).toMatchObject({ ok: true, value: { status: "unavailable", reason: "no_approved_tariff" } });
  });

  it("treats another user's connection or meter as not found", async () => {
    const { service, connectionId, meterId, repos } = await setup();
    expect(await service.estimate(neighbour.id, request(connectionId, meterId))).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    const otherMeter = (await repos.meters.listByConnection(demo.id, HOME))[0].id;
    expect(await service.estimate(demo.id, request(connectionId, otherMeter))).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });

  it("validates the request", async () => {
    const { service, connectionId, meterId } = await setup();
    const bad = await service.estimate(demo.id, request(connectionId, meterId, { period: { start: "2026-12-24", end: "2026-12-01" } }));
    expect(bad).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    const badUnits = await service.estimate(demo.id, request(connectionId, meterId, { units: { kind: "total", total: "lots" } }));
    expect(badUnits).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
  });

  it("gives no estimate when the status is not confirmed", async () => {
    const { service, connections, connectionId, meterId } = await setup();
    await connections.update(demo.id, connectionId, {
      nickname: "Flat",
      providerId: "b1000000-0000-4000-8000-000000000001",
      tariffCategoryId: "c1000000-0000-4000-8000-000000000001",
      meterType: "single_phase",
      meteringMode: "standard",
      sanctionedLoadKw: "2",
      residentialStatus: "",
    });
    const result = await service.estimate(demo.id, request(connectionId, meterId));
    expect(result).toMatchObject({ ok: true, value: { status: "unavailable", reason: "status_not_confirmed" } });
  });

  it("estimates each meter separately: a period across a meter replacement is refused", async () => {
    const { service, repos } = await setup();
    const meters = await repos.meters.listByConnection(demo.id, HOME);
    const old = meters.find((m) => m.removedAt !== null)!;
    const result = await service.estimate(
      demo.id,
      request(HOME, old.id, { period: { start: addDays(old.removedAt!, -10), end: addDays(old.removedAt!, 5) }, billingMonth: old.removedAt!.slice(0, 7) }),
    );
    expect(result).toMatchObject({ ok: true, value: { status: "unavailable", reason: "meter_changed" } });
  });

  it("backtests a bill on energy and fixed charges only", async () => {
    const { service, bills, connectionId } = await setup();
    const bill = (month: string, readingDate: string, extra: Record<string, unknown> = {}) =>
      bills.create(demo.id, {
        connectionId,
        billingMonth: month,
        readingDate,
        amountPayablePaisa: "2,000",
        registers: {},
        lineItems: [
          { type: "energy", label: "Energy", amountPaisa: "900" },
          { type: "fixed_charges", label: "Fixed", amountPaisa: "160" },
          { type: "taxes", label: "GST", amountPaisa: "500" },
        ],
        ...extra,
      });
    expect((await bill("2026-11", "2026-11-24")).ok).toBe(true);
    const latest = await bill("2026-12", "2026-12-24", { unitsBilled: "150" });
    if (!latest.ok) throw new Error(JSON.stringify(latest.error));
    const result = await service.backtestBill(demo.id, latest.value.id);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.value.comparisons).toEqual([{ versionCode: "SYNTHETIC-B", estimatedPaisa: 106_000, billedPaisa: 106_000, differencePaisa: 0, atLeast: false }]);

    expect(await service.backtestBill(neighbour.id, latest.value.id)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });

  it("does not backtest without the previous bill's reading date", async () => {
    const { service, bills, connectionId } = await setup();
    const only = await bills.create(demo.id, { connectionId, billingMonth: "2026-12", readingDate: "2026-12-24", unitsBilled: "150", amountPayablePaisa: "1", registers: {}, lineItems: [] });
    if (!only.ok) throw new Error("bill");
    const result = await service.backtestBill(demo.id, only.value.id);
    expect(result).toMatchObject({ ok: true, value: { outcome: { status: "unavailable", reason: "period_unknown" }, comparisons: [] } });
  });

  it("refuses synthetic tariff data in production", async () => {
    const { service, connectionId, meterId } = await setup({ production: true });
    expect(await service.estimate(demo.id, request(connectionId, meterId))).toMatchObject({ ok: false, error: { code: "UNAVAILABLE" } });
    expect(await service.currentCycle(demo.id, connectionId)).toMatchObject({ ok: false, error: { code: "UNAVAILABLE" } });
    expect(await service.tariffOverview(demo.id, [LESCO])).toMatchObject({ ok: false, error: { code: "UNAVAILABLE" } });
  });

  it("recalculates an estimate when a backdated version replaces the one in force (SYNTHETIC)", async () => {
    const live = syntheticTariffData();
    const { service, connectionId, meterId } = await setup({ tariffs: live });
    const before = await service.estimate(demo.id, request(connectionId, meterId));
    if (!before.ok || before.value.status !== "estimated") throw new Error("expected an estimate");
    expect(before.value.estimates[0].version.code).toBe("SYNTHETIC-B");

    const { data } = replaceVersion(live, {
      providerId: LESCO,
      oldCode: "SYNTHETIC-B",
      newCode: "SYNTHETIC-C",
      effectiveFrom: "2026-11-01",
      source: { ...live.sources[0], id: "5e000000-0000-4000-8000-0000000000c1", notificationNumber: "SYN-C", notificationDate: "2026-11-20" },
      rates: (c) => (Number(c.energyRate) + 1).toFixed(4),
      approvedAt: "2026-11-21T00:00:00.000Z",
    });
    Object.assign(live, data); // the repository now returns the replaced rows

    const after = await service.estimate(demo.id, request(connectionId, meterId));
    if (!after.ok || after.value.status !== "estimated") throw new Error("expected an estimate");
    expect(after.value.estimates[0].version.code).toBe("SYNTHETIC-C");
    expect(after.value.estimates[0].chargesBeforeTaxesPaisa).toBe(before.value.estimates[0].chargesBeforeTaxesPaisa + 150 * 100);
    expect(after.value.estimates[0].notes.some((n) => n.startsWith("SYNTHETIC-C replaced SYNTHETIC-B: it was notified on 20 Nov 2026"))).toBe(true);
  });
});

const LESCO = "b1000000-0000-4000-8000-000000000001";

describe("estimate service: current cycle", () => {
  let seq = 0;
  async function reading(ctx: Awaited<ReturnType<typeof setup>>, readAt: string, value: string, extra: Partial<{ status: "confirmed" | "unconfirmed"; meterId: string }> = {}) {
    const id = `f0000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
    const r = await ctx.repos.readings.create(demo.id, {
      id,
      connectionId: ctx.connectionId,
      meterId: extra.meterId ?? ctx.meterId,
      readAt,
      kind: "regular",
      source: "manual_entry",
      status: extra.status ?? "confirmed",
      supersedesId: null,
      correctionReason: null,
      notes: null,
      values: [{ register: "total", value, rolledOver: false, dialDigits: null }],
    });
    if (!r.ok) throw new Error(JSON.stringify(r.error));
  }
  const billWithReading = (ctx: Awaited<ReturnType<typeof setup>>, readingDate: string, currentReading: string | undefined) =>
    ctx.bills.create(demo.id, {
      connectionId: ctx.connectionId,
      billingMonth: readingDate.slice(0, 7),
      readingDate,
      amountPayablePaisa: "1,000",
      registers: currentReading ? { total: { previousReading: "", currentReading } } : {},
      lineItems: [],
    });

  describe("saved next reading date (P3-10)", () => {
    async function ready() {
      const ctx = await setup();
      await billWithReading(ctx, "2026-11-24", "1000");
      await reading(ctx, "2026-12-20T09:00:00+05:00", "1150");
      return ctx;
    }

    it("saves a valid date for the cycle and uses it without a date in the request", async () => {
      const ctx = await ready();
      const saved = await ctx.service.saveNextReadingDate(demo.id, ctx.connectionId, { nextReadingDate: "2026-12-24" });
      expect(saved).toMatchObject({ ok: true, value: { saved: true, view: { state: "estimate", nextReadingDateSaved: true } } });
      expect(await ctx.repos.nextReadings.get(demo.id, ctx.connectionId)).toMatchObject({ cycleStart: "2026-11-24", nextReadingDate: "2026-12-24", startValues: null });
      const cycle = await ctx.service.currentCycle(demo.id, ctx.connectionId);
      expect(cycle).toMatchObject({ ok: true, value: { state: "estimate", nextReadingDate: "2026-12-24", nextReadingDateSaved: true, billingMonth: "2026-12" } });
      const forecast = await ctx.service.forecastCycle(demo.id, ctx.connectionId);
      expect(forecast).toMatchObject({ ok: true, value: { cycle: { state: "estimate" }, forecast: { status: "forecast" } } });
    });

    it("does not save an invalid date, and says why", async () => {
      const ctx = await ready();
      const result = await ctx.service.saveNextReadingDate(demo.id, ctx.connectionId, { nextReadingDate: "2026-12-10" });
      expect(result).toMatchObject({ ok: true, value: { saved: false, view: { state: "needs_next_date", error: expect.stringMatching(/before your latest reading/) } } });
      expect(await ctx.repos.nextReadings.get(demo.id, ctx.connectionId)).toBeNull();
      expect(await ctx.service.saveNextReadingDate(demo.id, ctx.connectionId, { nextReadingDate: "" })).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    });

    it("a date in the request overrides the saved one without saving it", async () => {
      const ctx = await ready();
      await ctx.service.saveNextReadingDate(demo.id, ctx.connectionId, { nextReadingDate: "2026-12-24" });
      const cycle = await ctx.service.currentCycle(demo.id, ctx.connectionId, { nextReadingDate: "2027-01-02" });
      expect(cycle).toMatchObject({ ok: true, value: { state: "estimate", nextReadingDate: "2027-01-02", nextReadingDateSaved: false, billingMonth: "2027-01" } });
      expect(await ctx.repos.nextReadings.get(demo.id, ctx.connectionId)).toMatchObject({ nextReadingDate: "2026-12-24" });
    });

    it("is cleared when a new bill starts a new cycle, but not by a bill on the cycle start", async () => {
      const ctx = await ready();
      await ctx.service.saveNextReadingDate(demo.id, ctx.connectionId, { nextReadingDate: "2026-12-24" });
      // Editing the bill that started the cycle keeps the date.
      const [bill] = await ctx.repos.bills.list(demo.id, { connectionId: ctx.connectionId });
      expect((await ctx.repos.bills.update(demo.id, bill.id, { ...bill, notes: "edited" } as never)).ok).toBe(true);
      expect(await ctx.repos.nextReadings.get(demo.id, ctx.connectionId)).not.toBeNull();
      expect((await billWithReading(ctx, "2026-12-23", "1180")).ok).toBe(true);
      expect(await ctx.repos.nextReadings.get(demo.id, ctx.connectionId)).toBeNull();
      expect(await ctx.service.currentCycle(demo.id, ctx.connectionId)).toMatchObject({ ok: true, value: { state: "needs_reading", start: { date: "2026-12-23" } } });
    });

    it("is ignored when the cycle start no longer matches (e.g. the bill was deleted)", async () => {
      const ctx = await ready();
      await ctx.service.saveNextReadingDate(demo.id, ctx.connectionId, { nextReadingDate: "2026-12-24" });
      await ctx.repos.nextReadings.save(demo.id, ctx.connectionId, "2026-11-01", "2026-12-01");
      expect(await ctx.service.currentCycle(demo.id, ctx.connectionId)).toMatchObject({ ok: true, value: { state: "needs_next_date" } });
    });

    it("can be cleared by the owner", async () => {
      const ctx = await ready();
      await ctx.service.saveNextReadingDate(demo.id, ctx.connectionId, { nextReadingDate: "2026-12-24" });
      expect(await ctx.service.clearNextReadingDate(demo.id, ctx.connectionId)).toEqual({ ok: true, value: true });
      expect(await ctx.service.currentCycle(demo.id, ctx.connectionId)).toMatchObject({ ok: true, value: { state: "needs_next_date" } });
    });

    it("treats another user's connection as not found, and never shows them the date", async () => {
      const ctx = await ready();
      await ctx.service.saveNextReadingDate(demo.id, ctx.connectionId, { nextReadingDate: "2026-12-24" });
      expect(await ctx.service.saveNextReadingDate(neighbour.id, ctx.connectionId, { nextReadingDate: "2026-12-24" })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
      expect(await ctx.service.clearNextReadingDate(neighbour.id, ctx.connectionId)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
      expect(await ctx.repos.nextReadings.get(neighbour.id, ctx.connectionId)).toBeNull();
      expect(await ctx.repos.nextReadings.save(neighbour.id, ctx.connectionId, "2026-11-24", "2026-12-24")).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
      expect(await ctx.repos.nextReadings.get(demo.id, ctx.connectionId)).toMatchObject({ nextReadingDate: "2026-12-24" });
    });

    it("is removed with the connection", async () => {
      const ctx = await ready();
      await ctx.service.saveNextReadingDate(demo.id, ctx.connectionId, { nextReadingDate: "2026-12-24" });
      const deleted = await ctx.connections.remove(demo.id, ctx.connectionId);
      expect(deleted.ok).toBe(true);
      expect(await ctx.repos.nextReadings.get(demo.id, ctx.connectionId)).toBeNull();
    });

    describe("a cycle started from a reading the user typed (no bill)", () => {
      const typed = { startDate: "2026-11-30", startTotal: "500" };
      async function typedStart() {
        const ctx = await setup();
        await reading(ctx, "2026-12-20T09:00:00+05:00", "560");
        return ctx;
      }

      it("saves the typed start with the date, so the cycle and forecast work with no start or date in the request (dashboard)", async () => {
        const ctx = await typedStart();
        const saved = await ctx.service.saveNextReadingDate(demo.id, ctx.connectionId, { ...typed, nextReadingDate: "2026-12-30" });
        expect(saved).toMatchObject({ ok: true, value: { saved: true } });
        expect(await ctx.repos.nextReadings.get(demo.id, ctx.connectionId)).toMatchObject({
          cycleStart: "2026-11-30",
          nextReadingDate: "2026-12-30",
          startValues: [{ register: "total", value: "500.00" }],
        });
        const cycle = await ctx.service.currentCycle(demo.id, ctx.connectionId);
        expect(cycle).toMatchObject({
          ok: true,
          value: { state: "estimate", start: { source: "user", date: "2026-11-30", values: [{ value: "500.00" }] }, usage: { totalUnits: "60" }, nextReadingDate: "2026-12-30", nextReadingDateSaved: true },
        });
        const forecast = await ctx.service.forecastCycle(demo.id, ctx.connectionId);
        expect(forecast).toMatchObject({ ok: true, value: { cycle: { state: "estimate" }, forecast: { status: "forecast" } } });
      });

      it("without a confirmed date, nothing is saved and the dashboard asks for the start and the date", async () => {
        const ctx = await typedStart();
        expect(await ctx.service.currentCycle(demo.id, ctx.connectionId, typed)).toMatchObject({ ok: true, value: { state: "needs_next_date" } });
        expect(await ctx.repos.nextReadings.get(demo.id, ctx.connectionId)).toBeNull();
        expect(await ctx.service.currentCycle(demo.id, ctx.connectionId)).toMatchObject({ ok: true, value: { state: "needs_start", reason: "no_bill" } });
      });

      it("a start in the request still overrides the saved one", async () => {
        const ctx = await typedStart();
        await ctx.service.saveNextReadingDate(demo.id, ctx.connectionId, { ...typed, nextReadingDate: "2026-12-30" });
        const other = await ctx.service.currentCycle(demo.id, ctx.connectionId, { startDate: "2026-12-01", startTotal: "510" });
        expect(other).toMatchObject({ ok: true, value: { state: "needs_next_date", start: { date: "2026-12-01", values: [{ value: "510.00" }] } } });
      });

      it("a bill after the typed start begins a new cycle and clears the saved start and date", async () => {
        const ctx = await typedStart();
        await ctx.service.saveNextReadingDate(demo.id, ctx.connectionId, { ...typed, nextReadingDate: "2026-12-30" });
        expect((await billWithReading(ctx, "2026-12-22", "570")).ok).toBe(true);
        expect(await ctx.repos.nextReadings.get(demo.id, ctx.connectionId)).toBeNull();
        expect(await ctx.service.currentCycle(demo.id, ctx.connectionId)).toMatchObject({ ok: true, value: { state: "needs_reading", start: { source: "bill", date: "2026-12-22" } } });
      });

      it("another user never sees or uses the saved start", async () => {
        const ctx = await typedStart();
        await ctx.service.saveNextReadingDate(demo.id, ctx.connectionId, { ...typed, nextReadingDate: "2026-12-30" });
        expect(await ctx.service.currentCycle(neighbour.id, ctx.connectionId)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
        expect(await ctx.repos.nextReadings.get(neighbour.id, ctx.connectionId)).toBeNull();
      });

      it("the mock refuses a malformed saved start, as the database check does", async () => {
        const ctx = await typedStart();
        const bad = await ctx.repos.nextReadings.save(demo.id, ctx.connectionId, "2026-11-30", "2026-12-30", [
          { register: "total", value: "1" },
          { register: "peak", value: "1" },
        ]);
        expect(bad).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
      });
    });
  });

  it("asks for a start when there is no bill, and validates what the user enters", async () => {
    const ctx = await setup();
    expect(await ctx.service.currentCycle(demo.id, ctx.connectionId)).toMatchObject({ ok: true, value: { state: "needs_start", reason: "no_bill", error: null, synthetic: true } });
    const future = await ctx.service.currentCycle(demo.id, ctx.connectionId, { startDate: "2027-01-01", startTotal: "1000" });
    expect(future).toMatchObject({ ok: true, value: { state: "needs_start", error: expect.stringMatching(/future/) } });
    const bad = await ctx.service.currentCycle(demo.id, ctx.connectionId, { startDate: "2026-12-01", startTotal: "abc" });
    expect(bad).toMatchObject({ ok: true, value: { state: "needs_start", error: expect.stringMatching(/number/) } });
  });

  it("starts from the last bill's printed present reading and reading date", async () => {
    const ctx = await setup();
    expect((await billWithReading(ctx, "2026-11-24", "1000")).ok).toBe(true);
    const needs = await ctx.service.currentCycle(demo.id, ctx.connectionId);
    expect(needs).toMatchObject({ ok: true, value: { state: "needs_reading", start: { date: "2026-11-24", source: "bill", values: [{ register: "total" }] } } });

    // A reading on the bill's own reading day does not count; a later one does.
    await reading(ctx, "2026-11-24T18:00:00+05:00", "1003");
    await reading(ctx, "2026-12-20T09:00:00+05:00", "1150.50");
    await reading(ctx, "2026-12-22T09:00:00+05:00", "1300", { status: "unconfirmed" });
    const cycle = await ctx.service.currentCycle(demo.id, ctx.connectionId);
    if (!cycle.ok || cycle.value.state !== "needs_next_date") throw new Error(JSON.stringify(cycle));
    expect(cycle.value.usage).toMatchObject({ totalUnits: "150.5", days: 26, latest: { date: "2026-12-20" }, units: { kind: "total", total: "150.5" } });
    expect(cycle.value.suggestedNextReadingDate).toBe("2026-12-24");
  });

  it("estimates the usage so far once the next reading date is confirmed; its month is the billing month", async () => {
    const ctx = await setup();
    await billWithReading(ctx, "2026-11-24", "1000");
    await reading(ctx, "2026-12-20T09:00:00+05:00", "1150");
    const cycle = await ctx.service.currentCycle(demo.id, ctx.connectionId, { nextReadingDate: "2026-12-24" });
    if (!cycle.ok || cycle.value.state !== "estimate") throw new Error(JSON.stringify(cycle));
    expect(cycle.value.billingMonth).toBe("2026-12");
    expect(cycle.value.outcome).toMatchObject({ status: "estimated", estimates: [{ version: { code: "SYNTHETIC-B" }, billedUnits: "150" }] });
    const before = await ctx.service.currentCycle(demo.id, ctx.connectionId, { nextReadingDate: "2026-12-10" });
    expect(before).toMatchObject({ ok: true, value: { state: "needs_next_date", error: expect.stringMatching(/before your latest reading/) } });
  });

  it("uses a start the user enters when there is no bill", async () => {
    const ctx = await setup();
    await reading(ctx, "2026-12-20T09:00:00+05:00", "560");
    const cycle = await ctx.service.currentCycle(demo.id, ctx.connectionId, { startDate: "2026-11-30", startTotal: "500", nextReadingDate: "2026-12-30" });
    expect(cycle).toMatchObject({ ok: true, value: { state: "estimate", start: { source: "user", date: "2026-11-30", values: [{ value: "500.00" }] }, usage: { totalUnits: "60" } } });
  });

  it("asks for a start when the last bill has no present reading", async () => {
    const ctx = await setup();
    await billWithReading(ctx, "2026-11-24", undefined);
    expect(await ctx.service.currentCycle(demo.id, ctx.connectionId)).toMatchObject({ ok: true, value: { state: "needs_start", reason: "bill_without_reading" } });
  });

  it("shows a neutral conflict when the latest reading is below the bill's reading", async () => {
    const ctx = await setup();
    await billWithReading(ctx, "2026-11-24", "1000");
    await reading(ctx, "2026-12-20T09:00:00+05:00", "990");
    expect(await ctx.service.currentCycle(demo.id, ctx.connectionId, { nextReadingDate: "2026-12-24" })).toMatchObject({
      ok: true,
      value: { state: "reading_conflict", registers: ["total"], latest: { values: [{ value: "990" }] } },
    });
  });

  it("refuses when the meter in place now was installed after the cycle start (each meter separately)", async () => {
    const ctx = await setup();
    await billWithReading(ctx, "2026-11-24", "1000");
    const replacedLater = createEstimateService({
      repos: {
        ...ctx.repos,
        meters: {
          ...ctx.repos.meters,
          listByConnection: async (userId: string, connectionId: string) =>
            (await ctx.repos.meters.listByConnection(userId, connectionId)).map((m) => ({ ...m, installedAt: "2026-12-01" })),
        },
      },
      now: () => Date.parse("2026-12-24T12:00:00+05:00"),
      isProduction: () => false,
    });
    expect(await replacedLater.currentCycle(demo.id, ctx.connectionId)).toMatchObject({ ok: true, value: { state: "meter_changed", start: { date: "2026-11-24" } } });
  });

  it("does not let a user start predate the meter", async () => {
    const ctx = await setup();
    const fresh = createEstimateService({
      repos: {
        ...ctx.repos,
        meters: {
          ...ctx.repos.meters,
          listByConnection: async (userId: string, connectionId: string) =>
            (await ctx.repos.meters.listByConnection(userId, connectionId)).map((m) => ({ ...m, installedAt: "2026-12-01" })),
        },
      },
      now: () => Date.parse("2026-12-24T12:00:00+05:00"),
      isProduction: () => false,
    });
    const early = await fresh.currentCycle(demo.id, ctx.connectionId, { startDate: "2026-11-01", startTotal: "1" });
    expect(early).toMatchObject({ ok: true, value: { state: "needs_start", error: expect.stringMatching(/before this meter was installed/) } });
  });

  it("treats another user's connection as not found", async () => {
    const ctx = await setup();
    expect(await ctx.service.currentCycle(neighbour.id, ctx.connectionId)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await ctx.service.currentCycle(demo.id, "not-a-uuid")).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });
});

describe("estimate service: tariff overview", () => {
  it("lists approved versions only, with their sources, and flags synthetic data", async () => {
    const { service } = await setup();
    const result = await service.tariffOverview(demo.id, [LESCO, LESCO, "b1000000-0000-4000-8000-0000000000ff"]);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.value.synthetic).toBe(true);
    expect(result.value.providers).toHaveLength(1);
    expect(result.value.providers[0].versions.map((v) => v.code)).toEqual(["SYNTHETIC-B", "SYNTHETIC-A"]);
    expect(result.value.providers[0].versions[0].source?.title).toMatch(/SYNTHETIC/);
    expect(JSON.stringify(result.value)).not.toMatch(/DRAFT|99\.0/);
  });
});
