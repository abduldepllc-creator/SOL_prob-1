import { describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS } from "@/data/mock/demo-accounts";
import { createMockFileStorage } from "@/data/storage/mock-file-storage";
import { createBillService } from "@/services/bill-service";
import { createConnectionService } from "@/services/connection-service";
import { createDocumentService } from "@/services/document-service";
import { createInvestigatorService } from "@/services/investigator-service";

import { createTestContext } from "../../support/test-repositories";

// Synthetic bills only.
const [demo, neighbour] = DEMO_ACCOUNTS;

async function setup(isProduction = false) {
  const ctx = createTestContext();
  const connections = createConnectionService({ repos: ctx.repos, protector: ctx.protector });
  const files = createMockFileStorage({ mode: "memory", root: ".data/test-uploads" });
  const documents = createDocumentService({ repos: ctx.repos, files, logger: { error: () => undefined, warn: () => undefined } });
  const bills = createBillService({ repos: ctx.repos, protector: ctx.protector, documents });
  const investigator = createInvestigatorService({ repos: ctx.repos, isProduction: () => isProduction });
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
  const bill = async (month: string, units: string, rupees: string, extra: Record<string, unknown> = {}) => {
    const b = await bills.create(demo.id, {
      connectionId,
      billingMonth: month,
      readingDate: `${month}-24`,
      unitsBilled: units,
      amountPayablePaisa: rupees,
      registers: { total: { previousReading: "1000", currentReading: String(1000 + Number(units)) } },
      lineItems: [{ type: "energy", label: "Energy (synthetic)", amountPaisa: rupees }],
      ...extra,
    });
    if (!b.ok) throw new Error(JSON.stringify(b.error));
    return b.value.id;
  };
  return { ctx, bills, investigator, connectionId, bill };
}

describe("investigator service", () => {
  it("investigates the newest bill by default", async () => {
    const { investigator, connectionId, bill } = await setup();
    await bill("2026-01", "150", "1500");
    await bill("2026-02", "190", "2280", { readingEstimated: "yes" });
    const view = await investigator.view(demo.id, { connectionId });
    expect(view.ok).toBe(true);
    if (!view.ok) return;
    expect(view.value.connection?.id).toBe(connectionId);
    expect(view.value.bills.map((b) => b.billingMonth)).toEqual(["2026-02", "2026-01"]);
    const inv = view.value.investigation!;
    expect(inv.bill.billingMonth).toBe("2026-02");
    expect(inv.findings.map((f) => f.code)).toContain("reading_estimated");
    // Synthetic tariffs (mock): SYNTHETIC-A in January, SYNTHETIC-B in February.
    expect(inv.comparisons[0].findings.map((f) => f.code)).toContain("tariff_changed");
    expect(view.value.synthetic).toBe(true);
  });

  it("a chosen bill and connection", async () => {
    const { investigator, connectionId, bill } = await setup();
    const jan = await bill("2026-01", "150", "1500");
    await bill("2026-02", "190", "2280");
    const view = await investigator.view(demo.id, { connectionId, billId: jan });
    expect(view.ok && view.value.investigation?.bill.id).toBe(jan);
    expect(view.ok && view.value.investigation?.comparisons).toEqual([]);
  });

  it("another user's connection or bill is not found", async () => {
    const { investigator, connectionId, bill } = await setup();
    const jan = await bill("2026-01", "150", "1500");
    expect(await investigator.view(neighbour.id, { connectionId })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    const theirs = await investigator.view(neighbour.id, { billId: jan });
    expect(theirs).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await investigator.view(demo.id, { connectionId: "not-a-uuid" })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await investigator.view(demo.id, { billId: "e0000000-0000-4000-8000-00000000dead" })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });

  it("no connections or no bills: nothing to investigate, no error", async () => {
    const { investigator, connectionId } = await setup();
    const none = await investigator.view("00000000-0000-4000-8000-00000000beef");
    expect(none).toMatchObject({ ok: true, value: { connection: null, investigation: null } });
    const empty = await investigator.view(demo.id, { connectionId });
    expect(empty).toMatchObject({ ok: true, value: { bills: [], investigation: null } });
    // Without a choice, the first of the user's connections (the seeded demo Home) is used.
    const first = await investigator.view(demo.id);
    expect(first.ok && first.value.connection?.id).toBe("e0000000-0000-4000-8000-000000000001");
  });

  it("skips the tariff notes rather than use synthetic rows in production", async () => {
    const { investigator, connectionId, bill } = await setup(true);
    await bill("2026-01", "150", "1500");
    await bill("2026-02", "190", "2280");
    const view = await investigator.view(demo.id, { connectionId });
    expect(view.ok && view.value.synthetic).toBe(false);
    expect(view.ok && view.value.investigation!.comparisons[0].findings.map((f) => f.code)).not.toContain("tariff_changed");
  });
});

describe("bill: does the bill say the reading was estimated?", () => {
  it("saves yes, no and not answered, and can be changed", async () => {
    const { ctx, bills, bill } = await setup();
    const yes = await bill("2026-01", "150", "1500", { readingEstimated: "yes" });
    const no = await bill("2026-02", "150", "1500", { readingEstimated: "no" });
    const unanswered = await bill("2026-03", "150", "1500");
    const get = async (id: string) => {
      const r = await ctx.repos.bills.getById(demo.id, id);
      if (!r.ok) throw new Error("missing");
      return r.value.readingEstimated;
    };
    expect([await get(yes), await get(no), await get(unanswered)]).toEqual([true, false, null]);
    const before = await ctx.repos.bills.getById(demo.id, unanswered);
    if (!before.ok) throw new Error("missing");
    const updated = await bills.update(demo.id, unanswered, {
      connectionId: before.value.connectionId,
      billingMonth: "2026-03",
      readingDate: "2026-03-24",
      unitsBilled: "150",
      amountPayablePaisa: "1500",
      registers: { total: { previousReading: "1000", currentReading: "1150" } },
      lineItems: [{ type: "energy", label: "Energy (synthetic)", amountPaisa: "1500" }],
      readingEstimated: "yes",
    });
    expect(updated.ok).toBe(true);
    expect(await get(unanswered)).toBe(true);
  });

  it("refuses any other answer", async () => {
    const { bill } = await setup();
    await expect(bill("2026-01", "150", "1500", { readingEstimated: "maybe" })).rejects.toThrow(/Choose yes, no or not sure/);
  });
});
