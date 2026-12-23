import { describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS } from "@/data/mock/demo-accounts";
import { syntheticTariffData } from "@/data/mock/synthetic-tariffs";
import { createMockFileStorage } from "@/data/storage/mock-file-storage";
import { addDays } from "@/domain/shared/time";
import { createBillService } from "@/services/bill-service";
import { createConnectionService } from "@/services/connection-service";
import { createDocumentService } from "@/services/document-service";
import { createEstimateService } from "@/services/estimate-service";

import { createTestContext } from "../../support/test-repositories";

// SYNTHETIC tariff data only (mock adapter). No real rate appears here.
const [demo, neighbour] = DEMO_ACCOUNTS;
const HOME = "e0000000-0000-4000-8000-000000000001";

async function setup(options: { tariffs?: ReturnType<typeof syntheticTariffData> } = {}) {
  const ctx = createTestContext();
  const repos = options.tariffs ? { ...ctx.repos, tariffs: { loadForProvider: async () => structuredClone(options.tariffs!) } } : ctx.repos;
  const connections = createConnectionService({ repos: ctx.repos, protector: ctx.protector });
  const files = createMockFileStorage({ mode: "memory", root: ".data/test-uploads" });
  const documents = createDocumentService({ repos: ctx.repos, files, logger: { error: () => undefined, warn: () => undefined } });
  const bills = createBillService({ repos: ctx.repos, protector: ctx.protector, documents });
  const service = createEstimateService({ repos });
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
});
