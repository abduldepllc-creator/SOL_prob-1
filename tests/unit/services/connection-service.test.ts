import { describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS } from "@/data/mock/demo-accounts";
import { createConnectionService } from "@/services/connection-service";
import { createDashboardService } from "@/services/dashboard-service";
import { createUsageService } from "@/services/usage-service";

import { createTestContext } from "../../support/test-repositories";

const [demo, neighbour] = DEMO_ACCOUNTS;

const validInput = {
  nickname: "  Shop  ",
  providerId: "b1000000-0000-4000-8000-000000000003",
  tariffCategoryId: "c1000000-0000-4000-8000-000000000006",
  referenceNumber: "05 12345 6789012 U",
  meterType: "three_phase",
  meteringMode: "standard",
  sanctionedLoadKw: "7.5",
  meterMultiplier: "",
  status: "active",
};

function setup() {
  const ctx = createTestContext();
  const service = createConnectionService({ repos: ctx.repos, protector: ctx.protector });
  return { ...ctx, service };
}

describe("connection service", () => {
  it("creates a connection with normalized values and a masked reference", async () => {
    const { service } = setup();
    const result = await service.create(demo.id, validInput);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      nickname: "Shop",
      provider: { code: "FESCO" },
      tariffCategory: { code: "COMMERCIAL" },
      referenceNumberMasked: "•••• •••• 012U",
      sanctionedLoadKw: "7.50",
      meter: { meteringMode: "standard", multiplier: "1.0000", registers: ["total"], serialNumber: null },
    });
    expect(JSON.stringify(result.value)).not.toContain("6789012");
    expect(Object.keys(result.value)).not.toContain("meteringMode"); // lives on the meter only
  });

  it("records time-of-use on the meter, independent of the tariff category (audit I7)", async () => {
    const { service } = setup();
    const result = await service.create(demo.id, {
      ...validInput,
      tariffCategoryId: "c1000000-0000-4000-8000-000000000001", // Residential
      meteringMode: "time_of_use",
      meterMultiplier: "2",
    });
    expect(result.ok && result.value.meter).toMatchObject({
      meteringMode: "time_of_use",
      registers: ["peak", "off_peak"],
      multiplier: "2.0000",
    });
  });

  it("binds the stored ciphertext to the new connection's id", async () => {
    const { service, repos, protector } = setup();
    const result = await service.create(demo.id, validInput);
    if (!result.ok) throw new Error("create failed");
    const stored = await repos.connections.getById(demo.id, result.value.id);
    if (!stored.ok) throw new Error("not stored");
    expect(protector.reveal(stored.value.referenceNumber.ciphertext, { userId: demo.id, connectionId: result.value.id })).toBe(
      "05123456789012U",
    );
  });

  it("corrects the active meter on edit without creating a second meter", async () => {
    const { service, repos } = setup();
    const created = await service.create(demo.id, validInput);
    if (!created.ok) throw new Error("setup failed");
    const updated = await service.update(demo.id, created.value.id, {
      ...validInput,
      referenceNumber: "",
      meteringMode: "time_of_use",
      meterMultiplier: "1.5",
    });
    expect(updated.ok && updated.value.meter).toMatchObject({ meteringMode: "time_of_use", multiplier: "1.5000" });
    expect(await repos.meters.listByConnection(demo.id, created.value.id)).toHaveLength(1);
  });

  it("returns field errors for invalid input", async () => {
    const { service } = setup();
    const result = await service.create(demo.id, {
      ...validInput,
      nickname: "",
      providerId: "not-a-uuid",
      referenceNumber: "12",
      sanctionedLoadKw: "-3",
      meterType: "four_phase",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("VALIDATION");
    expect(Object.keys(result.error.fieldErrors ?? {})).toEqual(
      expect.arrayContaining(["nickname", "providerId", "referenceNumber", "sanctionedLoadKw", "meterType"]),
    );
  });

  it("reports duplicate reference numbers on the reference field", async () => {
    const { service } = setup();
    await service.create(demo.id, validInput);
    const again = await service.create(demo.id, { ...validInput, referenceNumber: "0512345-6789012u" });
    expect(!again.ok && again.error.fieldErrors?.referenceNumber).toBeTruthy();
  });

  it("keeps the stored reference number when the edit leaves it blank", async () => {
    const { service } = setup();
    const created = await service.create(demo.id, validInput);
    if (!created.ok) throw new Error("setup failed");
    const updated = await service.update(demo.id, created.value.id, {
      ...validInput,
      referenceNumber: "",
      nickname: "Shop (renamed)",
      status: "inactive",
    });
    expect(updated.ok && updated.value).toMatchObject({
      nickname: "Shop (renamed)",
      status: "inactive",
      referenceNumberMasked: "•••• •••• 012U",
    });
  });

  it("treats malformed ids and other users' records as not found", async () => {
    const { service } = setup();
    const [theirs] = await service.list(neighbour.id);
    for (const result of [
      await service.get(demo.id, "../etc/passwd"),
      await service.get(demo.id, theirs.id),
      await service.setStatus(demo.id, theirs.id, "inactive"),
      await service.remove(demo.id, theirs.id),
    ]) {
      expect(!result.ok && result.error.code).toBe("NOT_FOUND");
    }
  });

  it("toggles status and summarizes counts", async () => {
    const { service } = setup();
    const [first] = await service.list(demo.id);
    await service.setStatus(demo.id, first.id, "inactive");
    expect(await service.summarize(demo.id)).toEqual({ total: 2, active: 0, inactive: 2 });
    const invalid = await service.setStatus(demo.id, first.id, "deleted");
    expect(!invalid.ok && invalid.error.code).toBe("VALIDATION");
  });
});

describe("dashboard service", () => {
  it("shows usage calculated from the user's own readings, with no illustrative figures", async () => {
    const ctx = createTestContext();
    const connections = createConnectionService({ repos: ctx.repos, protector: ctx.protector });
    const usage = createUsageService({ repos: ctx.repos, now: () => new Date("2026-12-01T12:00:00Z") });
    const dashboard = createDashboardService({ repos: ctx.repos, connections, usage });
    const data = await dashboard.getDashboard(demo.id);
    expect(data.displayName).toBe("Demo Household");
    expect(data.connections).toEqual({ total: 2, active: 1, inactive: 1 });
    expect(data.primaryConnection?.nickname).toBe("Home (Demo)");
    expect(data).not.toHaveProperty("illustration");
    // Only active connections are summarized; Home (Demo) has seeded readings.
    expect(data.usage.map((u) => u.nickname)).toEqual(["Home (Demo)"]);
    expect(data.usage[0].hasUsage).toBe(true);
    expect(data.usage[0].last30.dailyAverage).toMatch(/^\d+\.\d{6}$/);
    expect(data.progress).toEqual({ hasReadings: true, hasBills: true });
    expect(data.recentActivity.length).toBeGreaterThan(0);
  });

  it("returns an empty usage summary for a user without readings", async () => {
    const ctx = createTestContext();
    const connections = createConnectionService({ repos: ctx.repos, protector: ctx.protector });
    const usage = createUsageService({ repos: ctx.repos });
    const created = await connections.create(demo.id, { ...validInput, referenceNumber: "05 99999 6789012 U" });
    expect(created.ok).toBe(true);
    const fresh = (await usage.dashboard(demo.id)).find((u) => u.nickname === "Shop");
    expect(fresh).toMatchObject({ hasUsage: false, lastReadingAt: null, last30: { units: null, dailyAverage: null } });
  });
});
