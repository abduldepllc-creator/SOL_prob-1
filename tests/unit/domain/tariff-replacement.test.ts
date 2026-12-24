import { describe, expect, it } from "vitest";

import { K_ELECTRIC_PROVIDER_ID, syntheticTariffData } from "@/data/mock/synthetic-tariffs";
import { estimateBill, type EstimateInput } from "@/domain/tariffs/estimate";
import { approvedOnly } from "@/domain/tariffs/types";
import { replaceVersion } from "../../support/tariff-replacement";

/**
 * SYNTHETIC data only. A tariff notified in mid-January 2027 that applies from
 * 1 January 2027 replaces the open-ended version in force (the procedure in
 * docs/tariff-update.md and migration 0018).
 */
const RESIDENTIAL = "c1000000-0000-4000-8000-000000000001";
const SOURCE = {
  id: "5e000000-0000-4000-8000-0000000000c1",
  title: "SYNTHETIC notification for tests (not a real tariff)",
  url: "https://example.invalid/synthetic-c",
  issuer: "SYNTHETIC",
  notificationNumber: "SYN-C",
  notificationDate: "2027-01-15",
  checkedOn: "2027-01-16",
};

function input(o: Partial<EstimateInput> = {}): EstimateInput {
  return {
    providerId: K_ELECTRIC_PROVIDER_ID,
    category: { id: RESIDENTIAL, sector: "residential" },
    connection: { meterType: "single_phase", sanctionedLoadKw: "2.00", residentialStatus: "unprotected", isPrepaid: false, hasNetMetering: false },
    meteringMode: "standard",
    period: { start: "2027-01-01", end: "2027-01-31" },
    billingMonth: "2027-01",
    units: { kind: "total", total: "300" },
    mdiKw: null,
    ...o,
  };
}

function replaced() {
  const before = syntheticTariffData();
  const { data, withdrawn } = replaceVersion(before, {
    providerId: K_ELECTRIC_PROVIDER_ID,
    oldCode: "SYNTHETIC-B",
    newCode: "SYNTHETIC-C",
    effectiveFrom: "2027-01-01",
    source: SOURCE,
    rates: (c) => (Number(c.energyRate) + 1).toFixed(4),
    approvedAt: "2027-01-16T00:00:00.000Z",
  });
  return { before, data, withdrawn };
}

function total(data: ReturnType<typeof syntheticTariffData>, i: EstimateInput) {
  const outcome = estimateBill(approvedOnly(data), i);
  if (outcome.status !== "estimated") throw new Error(`${outcome.reason}: ${outcome.message}`);
  return outcome;
}

describe("backdated replacement (SYNTHETIC)", () => {
  it("keeps the old approved rows unchanged except their status", () => {
    const { before, withdrawn } = replaced();
    const original = before.versions.find((v) => v.providerId === K_ELECTRIC_PROVIDER_ID && v.code === "SYNTHETIC-B")!;
    expect({ ...withdrawn, status: original.status }).toEqual(original);
    expect(withdrawn.status).toBe("withdrawn");
  });

  it("recalculates estimates for days after the new start date, and shows a short note", () => {
    const { before, data } = replaced();
    const old = total(before, input());
    const now = total(data, input());
    expect(now.estimates[0].version.code).toBe("SYNTHETIC-C");
    // Every unit is 1 Rs dearer under SYNTHETIC-C.
    const energy = (o: typeof old) => o.estimates[0].lines.filter((l) => l.kind === "energy").reduce((s, l) => s + l.amountPaisa, 0);
    expect(energy(now) - energy(old)).toBe(300 * 100);
    expect(now.estimates[0].notes).toContain(
      "SYNTHETIC-C replaced SYNTHETIC-B: it was notified on 15 Jan 2027 and applies from 1 Jan 2027. Estimates for these dates were recalculated with it.",
    );
  });

  it("leaves estimates before the new start date with the same amounts (the shortened copy SYNTHETIC-B.1)", () => {
    const { before, data } = replaced();
    const dec = { period: { start: "2026-11-24", end: "2026-12-24" }, billingMonth: "2026-12" };
    const old = total(before, input(dec));
    const now = total(data, input(dec));
    expect(now.estimates[0].version.code).toBe("SYNTHETIC-B.1");
    expect(now.estimates[0].chargesBeforeTaxesPaisa).toBe(old.estimates[0].chargesBeforeTaxesPaisa);
    expect(now.estimates[0].notes.some((n) => n.startsWith("SYNTHETIC-B.1 replaced SYNTHETIC-B"))).toBe(true);
  });

  it("a cycle across 1 January uses both new versions", () => {
    const { data } = replaced();
    const outcome = total(data, input({ period: { start: "2026-12-15", end: "2027-01-14" } }));
    expect(outcome.estimates.map((e) => e.version.code).sort()).toEqual(["SYNTHETIC-B.1", "SYNTHETIC-C"]);
    expect(outcome.coverage).toBeNull();
  });

  it("refuses a replacement that does not start inside the old version", () => {
    expect(() =>
      replaceVersion(syntheticTariffData(), {
        providerId: K_ELECTRIC_PROVIDER_ID,
        oldCode: "SYNTHETIC-A",
        newCode: "SYNTHETIC-C",
        effectiveFrom: "2027-01-01",
        source: SOURCE,
        rates: (c) => c.energyRate,
        approvedAt: "2027-01-16T00:00:00.000Z",
      }),
    ).toThrow("must start inside");
  });
});
