import { describe, expect, it } from "vitest";

import { APPROVED_TARIFF_DATA } from "@/data/reference/approved-tariffs";
import { estimateBill, type EstimateInput } from "@/domain/tariffs/estimate";

/**
 * Worked examples from docs/tariff-review-2026.md §7. They hold the expected
 * TOTALS only — no rates — and run once approved real rates are mirrored in
 * src/data/reference/approved-tariffs.ts. Until then they are skipped (and the
 * placeholder test below says so).
 */
const LESCO = "b1000000-0000-4000-8000-000000000001";
const RESIDENTIAL = "c1000000-0000-4000-8000-000000000001";
const data = APPROVED_TARIFF_DATA;

function input(o: Partial<EstimateInput>, connection: Partial<EstimateInput["connection"]>): EstimateInput {
  return {
    providerId: LESCO,
    category: { id: RESIDENTIAL, sector: "residential" },
    connection: { meterType: "single_phase", sanctionedLoadKw: "2.00", residentialStatus: "unprotected", isPrepaid: false, hasNetMetering: false, ...connection },
    meteringMode: "standard",
    period: { start: "2026-11-24", end: "2026-12-24" },
    billingMonth: "2026-12",
    units: { kind: "total", total: "0" },
    mdiKw: null,
    ...o,
  };
}

function single(i: EstimateInput) {
  const outcome = estimateBill(data!, i);
  if (outcome.status !== "estimated") throw new Error(`${outcome.reason}: ${outcome.message}`);
  expect(outcome.estimates).toHaveLength(1);
  return outcome.estimates[0];
}

describe("worked examples (real rates)", () => {
  it("are waiting for owner-approved rates", () => {
    expect(data === null || data.versions.every((v) => v.status === "approved")).toBe(true);
  });

  describe.skipIf(data === null)("docs/tariff-review-2026.md §7, V2, billing month December 2026", () => {
    it("A. protected, 150 units, 2 kW: 2,912.72 before taxes; sales tax illustration 524.29", () => {
      const e = single(input({ units: { kind: "total", total: "150" } }, { residentialStatus: "protected", sanctionedLoadKw: "2.00" }));
      expect(e.chargesBeforeTaxesPaisa).toBe(291_272);
      expect(e.salesTax?.amountPaisa).toBe(52_429);
    });

    it("B. unprotected, 350 units, 4 kW: 15,780.18 before taxes; sales tax illustration 2,840.43", () => {
      const e = single(input({ units: { kind: "total", total: "350" } }, { sanctionedLoadKw: "4.00" }));
      expect(e.chargesBeforeTaxesPaisa).toBe(1_578_018);
      expect(e.salesTax?.amountPaisa).toBe(284_043);
    });

    it("C. time of use, 8 kW, 120 peak + 480 off-peak, MDI 5 kW: 28,004.28 before taxes; sales tax 5,040.77", () => {
      const e = single(
        input(
          { meteringMode: "time_of_use", units: { kind: "time_of_use", peak: "120", offPeak: "480" }, mdiKw: "5.00" },
          { sanctionedLoadKw: "8.00", meterType: "three_phase", residentialStatus: null },
        ),
      );
      expect(e.chargesBeforeTaxesPaisa).toBe(2_800_428);
      expect(e.salesTax?.amountPaisa).toBe(504_077);
      // Income tax is a note only (never an amount) at this bill size.
      expect(e.notes.length).toBeGreaterThan(0);
    });

    it("D. lifeline, 80 units: 619.20, no fixed charge, exempt from the adjustments", () => {
      const e = single(input({ units: { kind: "total", total: "80" } }, { residentialStatus: "lifeline", sanctionedLoadKw: "1.00" }));
      expect(e.chargesBeforeTaxesPaisa).toBe(61_920);
      expect(e.lines.every((l) => l.kind === "energy")).toBe(true);
    });

    it("B under V1 (January 2026 billing): energy and fixed charge 13,496.50; adjustments not included", () => {
      // Owner decision (round 5): the reading period lies inside January 2026, which V1 fully covers ("under V1,
      // January 2026", §7). The expected total is unchanged. A period starting before V1 is tested below.
      const outcome = estimateBill(data!, input({ units: { kind: "total", total: "350" }, period: { start: "2026-01-01", end: "2026-01-31" }, billingMonth: "2026-01" }, { sanctionedLoadKw: "4.00" }));
      if (outcome.status !== "estimated") throw new Error(outcome.reason);
      const e = outcome.estimates[0];
      expect(e.lines.filter((l) => l.kind === "energy" || l.kind === "fixed").reduce((s, l) => s + l.amountPaisa, 0)).toBe(1_349_650);
      expect(outcome.notIncluded.map((i) => i.code)).toEqual(expect.arrayContaining(["fuel_charges_adjustment", "quarterly_adjustment"]));
    });

    it("B under V1 from 24 Dec 2025: only the 23 days V1 covers are priced (13,496.50 x 23/31, line by line); the rest is listed", () => {
      const outcome = estimateBill(data!, input({ units: { kind: "total", total: "350" }, period: { start: "2025-12-24", end: "2026-01-24" }, billingMonth: "2026-01" }, { sanctionedLoadKw: "4.00" }));
      if (outcome.status !== "estimated") throw new Error(outcome.reason);
      const e = outcome.estimates[0];
      // Energy 1,329,650 x 23/31 = 986,514.5 -> 986,515; fixed 20,000 x 23/31 = 14,838.7 -> 14,839.
      expect(e.lines.filter((l) => l.kind === "energy" || l.kind === "fixed").reduce((s, l) => s + l.amountPaisa, 0)).toBe(1_001_354);
      expect(e.derivedRules).toContain("partial_coverage");
      expect(outcome.notIncluded[0].label).toBe("Usage from 24 Dec 2025 to 31 Dec 2025 (8 days, about 90 units)");
    });
  });
});
