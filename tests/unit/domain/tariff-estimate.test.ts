import { describe, expect, it } from "vitest";

import { syntheticTariffData } from "@/data/mock/synthetic-tariffs";
import { format, mulDivRound, mustScaled, roundTo, toPaisaRounded } from "@/domain/tariffs/arithmetic";
import { estimateBill, type EstimateInput, type EstimateOutcome } from "@/domain/tariffs/estimate";
import type { TariffData } from "@/domain/tariffs/types";

// SYNTHETIC rates only (src/data/mock/synthetic-tariffs.ts). No real tariff appears in this file.
const LESCO = "b1000000-0000-4000-8000-000000000001";
const TESCO = "b1000000-0000-4000-8000-000000000011";
const K_ELECTRIC = "b1000000-0000-4000-8000-000000000002";
const RESIDENTIAL = "c1000000-0000-4000-8000-000000000001";

const data = syntheticTariffData();

function input(overrides: Partial<EstimateInput> = {}, connection: Partial<EstimateInput["connection"]> = {}): EstimateInput {
  return {
    providerId: LESCO,
    category: { id: RESIDENTIAL, sector: "residential" },
    connection: { meterType: "single_phase", sanctionedLoadKw: "2.00", residentialStatus: "unprotected", isPrepaid: false, hasNetMetering: false, ...connection },
    meteringMode: "standard",
    // 30 days, billed in December 2026: SYNTHETIC-B and the synthetic QTA apply.
    period: { start: "2026-11-24", end: "2026-12-24" },
    billingMonth: "2026-12",
    units: { kind: "total", total: "150" },
    mdiKw: null,
    ...overrides,
  };
}

function estimated(outcome: EstimateOutcome) {
  if (outcome.status !== "estimated") throw new Error(`expected an estimate, got ${outcome.reason}: ${outcome.message}`);
  return outcome;
}
const only = (outcome: EstimateOutcome) => {
  const e = estimated(outcome);
  expect(e.estimates).toHaveLength(1);
  return e.estimates[0];
};
const energyPaisa = (o: EstimateOutcome) => only(o).lines.filter((l) => l.kind === "energy").reduce((s, l) => s + l.amountPaisa, 0);
const fixedPaisa = (o: EstimateOutcome) => only(o).lines.filter((l) => l.kind === "fixed").reduce((s, l) => s + l.amountPaisa, 0);
const units = (total: string) => ({ units: { kind: "total" as const, total } });

describe("estimate engine: a complete synthetic estimate", () => {
  it("adds energy, fixed charge and adjustment; shows sales tax separately; lists what is not included", () => {
    const outcome = estimated(estimateBill(data, input()));
    const e = outcome.estimates[0];
    expect(e.version.code).toBe("SYNTHETIC-B");
    expect(e.source?.title).toMatch(/SYNTHETIC/);
    expect(e.lines.map((l) => [l.kind, l.quantity, l.rate, l.amountPaisa])).toEqual([
      ["energy", "150", "6.00", 90_000],
      ["fixed", "2", "80.00", 16_000],
      ["adjustment", "150", "0.5000", 7_500],
    ]);
    expect(e.chargesBeforeTaxesPaisa).toBe(113_500);
    expect(e.salesTax).toMatchObject({ label: "Estimated sales tax on the charges shown", ratePercent: "10.0000", amountPaisa: 11_350 });
    expect(e.atLeast).toBe(false);
    expect(e.derivedRules).toEqual(expect.arrayContaining(["rounding", "whole_slab_unprotected", "fixed_charge_slab_by_total", "effective_date_derived"]));
    // Income tax: a neutral note near/above the (synthetic) threshold, never an amount.
    expect(e.notes.join(" ")).toMatch(/SYNTHETIC NOTE/);

    const codes = outcome.notIncluded.map((i) => i.code);
    expect(codes).toEqual(
      expect.arrayContaining(["fuel_charges_adjustment", "ELECTRICITY_DUTY", "PTV_FEE", "DEBT_SERVICE_SURCHARGE", "FURTHER_TAX", "INCOME_TAX", "ARREARS_AND_OTHER"]),
    );
    expect(codes).not.toContain("SALES_TAX");
    expect(codes).not.toContain("quarterly_adjustment");
    expect(outcome.notIncluded.every((i) => /^Not included/.test(i.reason))).toBe(true);
    expect(outcome.multipleVersionsNote).toBeNull();
  });
});

describe("estimate engine: unapproved data is never used", () => {
  it("ignores draft versions, adjustments and tax rules even when they are passed in", () => {
    const outcome = estimated(estimateBill(data, input({ period: { start: "2026-06-01", end: "2026-07-01" }, billingMonth: "2026-07" })));
    const all = JSON.stringify(outcome);
    expect(outcome.estimates.map((e) => e.version.code)).toEqual(["SYNTHETIC-B"]);
    expect(all).not.toMatch(/99\.0|9999|DRAFT/);
    // The draft fuel adjustment and draft PTV rule leave both listed as not included.
    expect(outcome.notIncluded.map((i) => i.code)).toEqual(expect.arrayContaining(["fuel_charges_adjustment", "PTV_FEE"]));
  });

  it("gives no estimate when only unapproved versions exist", () => {
    const draftsOnly: TariffData = { ...data, versions: data.versions.filter((v) => v.status !== "approved") };
    expect(estimateBill(draftsOnly, input())).toMatchObject({ status: "unavailable", reason: "no_approved_tariff" });
    const withdrawn: TariffData = { ...data, versions: data.versions.map((v) => ({ ...v, status: "withdrawn" as const })) };
    expect(estimateBill(withdrawn, input())).toMatchObject({ status: "unavailable", reason: "no_approved_tariff" });
  });

  it("gives no estimate for another provider's or category's tariff", () => {
    expect(estimateBill(data, input({ providerId: "b1000000-0000-4000-8000-0000000000ff" }))).toMatchObject({ reason: "no_approved_tariff" });
    expect(estimateBill(data, input({ category: { id: "c1000000-0000-4000-8000-000000000010", sector: "residential" } }))).toMatchObject({
      reason: "no_approved_tariff",
    });
  });
});

describe("estimate engine: slab boundaries (synthetic SYNTHETIC-B)", () => {
  it.each([
    ["0", 0, 14_000],
    ["1", 500, 14_000],
    ["100", 50_000, 14_000],
    ["100.01", 60_006, 16_000],
    ["101", 60_600, 16_000],
    ["200", 120_000, 16_000],
    ["201", 140_700, 18_000],
    ["300", 210_000, 18_000],
    ["301", 240_800, 20_000],
    ["400", 320_000, 20_000],
    ["401", 360_900, 22_000],
    ["1000", 900_000, 22_000],
  ])("unprotected, %s units: whole slab energy %i paisa, fixed %i paisa", (u, energy, fixed) => {
    const o = estimateBill(data, input(units(u)));
    expect(energyPaisa(o)).toBe(energy);
    expect(fixedPaisa(o)).toBe(fixed);
  });

  it.each([
    ["100", 30_000, 10_000],
    ["100.5", 30_200, 12_000],
    ["101", 30_400, 12_000],
    ["200", 70_000, 12_000],
  ])("protected, %s units: telescopic energy %i paisa, fixed %i paisa", (u, energy, fixed) => {
    const o = estimateBill(data, input(units(u), { residentialStatus: "protected" }));
    expect(energyPaisa(o)).toBe(energy);
    expect(fixedPaisa(o)).toBe(fixed);
  });

  it("protected: lists each telescopic block on its own line", () => {
    const e = only(estimateBill(data, input(units("150"), { residentialStatus: "protected" })));
    expect(e.lines.filter((l) => l.kind === "energy").map((l) => [l.quantity, l.rate])).toEqual([
      ["100", "3.00"],
      ["50", "4.00"],
    ]);
  });

  it.each([
    ["50", 5_000],
    ["51", 10_200],
    ["100", 20_000],
  ])("lifeline, %s units: %i paisa, no fixed charge, no minimum, exempt from the adjustment", (u, energy) => {
    const e = only(estimateBill(data, input(units(u), { residentialStatus: "lifeline", sanctionedLoadKw: "1.00" })));
    expect(e.lines.map((l) => l.kind)).toEqual(["energy"]);
    expect(e.chargesBeforeTaxesPaisa).toBe(energy);
  });
});

describe("estimate engine: refuses cases without a confirmed rule", () => {
  it.each([
    ["status not confirmed", input({}, { residentialStatus: null }), "status_not_confirmed"],
    ["prepaid", input({}, { isPrepaid: true }), "prepaid"],
    ["net metering", input({}, { hasNetMetering: true }), "net_metering"],
    ["non-residential", input({ category: { id: RESIDENTIAL, sector: "commercial" } }), "not_residential"],
    ["no sanctioned load", input({}, { sanctionedLoadKw: null }), "sanctioned_load_missing"],
    ["5 kW without time-of-use readings", input({}, { sanctionedLoadKw: "5.00" }), "needs_time_of_use_readings"],
    ["lifeline above 100 units", input(units("101"), { residentialStatus: "lifeline", sanctionedLoadKw: "1.00" }), "status_does_not_fit"],
    ["lifeline on three-phase", input(units("40"), { residentialStatus: "lifeline", sanctionedLoadKw: "1.00", meterType: "three_phase" }), "status_does_not_fit"],
    ["lifeline above 1 kW", input(units("40"), { residentialStatus: "lifeline", sanctionedLoadKw: "1.50" }), "status_does_not_fit"],
    ["readings that do not match the meter", input({ meteringMode: "time_of_use" }), "invalid_input"],
    ["an empty period", input({ period: { start: "2026-12-24", end: "2026-12-24" } }), "invalid_input"],
    ["negative units", input(units("-5")), "invalid_input"],
    ["units with three decimals", input(units("1.234")), "invalid_input"],
  ])("%s", (_label, i, reason) => {
    expect(estimateBill(data, i)).toMatchObject({ status: "unavailable", reason });
  });

  it("estimates just below 5 kW", () => {
    expect(estimateBill(data, input({}, { sanctionedLoadKw: "4.99" })).status).toBe("estimated");
  });
});

describe("estimate engine: time of use", () => {
  const tou = (mdiKw: string | null, overrides: Partial<EstimateInput> = {}) =>
    input(
      { meteringMode: "time_of_use", units: { kind: "time_of_use", peak: "120", offPeak: "480" }, mdiKw, ...overrides },
      { sanctionedLoadKw: "8.00", meterType: "three_phase", residentialStatus: null },
    );

  it("prices peak and off-peak separately; fixed charge on max(share of sanctioned load, MDI)", () => {
    const e = only(estimateBill(data, tou("5")));
    expect(e.lines.map((l) => [l.kind, l.quantity, l.amountPaisa])).toEqual([
      ["energy", "120", 144_000],
      ["energy", "480", 480_000],
      ["fixed", "5", 50_000],
      ["adjustment", "600", 30_000],
    ]);
    expect(e.atLeast).toBe(false);
  });

  it("uses the share of sanctioned load when it is above the MDI", () => {
    expect(fixedPaisa(estimateBill(data, tou("3.5")))).toBe(40_000);
  });

  it('without MDI, shows the fixed charge on the share of sanctioned load, labelled "at least"', () => {
    const e = only(estimateBill(data, tou(null)));
    const fixed = e.lines.find((l) => l.kind === "fixed")!;
    expect(fixed).toMatchObject({ quantity: "4", amountPaisa: 40_000, atLeast: true });
    expect(fixed.label).toMatch(/at least/);
    expect(e.atLeast).toBe(true);
  });

  it("never gives peak-hour advice (no such field exists)", () => {
    expect(JSON.stringify(estimateBill(data, tou("5")))).not.toMatch(/PM|o'clock|shift/i);
  });
});

describe("estimate engine: periods, versions and minimum charge", () => {
  it("uses only the version in force on the period's days (half-open: the end reading day is not a day of use)", () => {
    const january = estimated(estimateBill(data, input({ period: { start: "2026-01-01", end: "2026-02-01" }, billingMonth: "2026-01" })));
    expect(january.estimates.map((e) => e.version.code)).toEqual(["SYNTHETIC-A"]);
    expect(january.uncertainStarts).toEqual([]);
    const later = estimated(estimateBill(data, input({ period: { start: "2026-03-05", end: "2026-04-04" }, billingMonth: "2026-04" })));
    expect(later.estimates.map((e) => e.version.code)).toEqual(["SYNTHETIC-B"]);
    expect(later.multipleVersionsNote).toBeNull();
  });

  it("applies the minimum charge as a floor where no fixed charge applies (derived rule)", () => {
    const o = estimateBill(data, input({ ...units("2"), period: { start: "2026-01-01", end: "2026-01-31" }, billingMonth: "2026-01" }, { residentialStatus: "protected" }));
    const e = only(o);
    expect(e.lines.map((l) => [l.kind, l.amountPaisa])).toEqual([
      ["energy", 600],
      ["minimum", 400],
    ]);
    expect(e.chargesBeforeTaxesPaisa).toBe(1_000);
    expect(e.derivedRules).toContain("minimum_charge_as_floor");
    // No approved adjustment for January: listed as not included, never as zero.
    expect(estimated(o).notIncluded.map((i) => i.code)).toContain("quarterly_adjustment");
  });

  it("uses the three-phase minimum charge for three-phase connections", () => {
    const e = only(estimateBill(data, input({ ...units("0"), period: { start: "2026-01-01", end: "2026-01-31" }, billingMonth: "2026-01" }, { meterType: "three_phase" })));
    expect(e.chargesBeforeTaxesPaisa).toBe(2_000);
  });

  it("pro-rates a long reading period to the billing month and carries the rest forward (derived rule)", () => {
    // 33 days billed in December (31 days): 309 x 31 / 33 = 290.27 -> 290 units billed, 19 carried forward.
    const e = only(estimateBill(data, input({ ...units("309"), period: { start: "2026-11-01", end: "2026-12-04" } })));
    expect(e.billedUnits).toBe("290");
    expect(e.carriedForwardUnits).toBe("19");
    expect(e.lines[0]).toMatchObject({ kind: "energy", quantity: "290", rate: "7.00" });
    expect(e.derivedRules).toContain("long_period_proration");
  });

  it("does not pro-rate a short period", () => {
    const e = only(estimateBill(data, input({ ...units("150"), period: { start: "2026-12-01", end: "2026-12-20" } })));
    expect(e).toMatchObject({ billedUnits: "150", carriedForwardUnits: null });
    expect(e.derivedRules).not.toContain("long_period_proration");
  });
});

// SYNTHETIC-A ends 2026-02-01; SYNTHETIC-B is stored from 2026-02-01 (no overlap between
// approved versions) with its true start uncertain until 2026-03-01, like V2 (S.R.O. 279).
describe("estimate engine: February 2026 (a version whose start date is uncertain)", () => {
  const feb = (start: string, end: string, billingMonth: string) => estimated(estimateBill(data, input({ period: { start, end }, billingMonth })));
  const codes = (o: ReturnType<typeof feb>) => o.estimates.map((e) => [e.version.code, e.shownBecause]);

  it("a cycle entirely inside February is shown under both versions, never blended", () => {
    const o = feb("2026-02-02", "2026-02-28", "2026-03");
    expect(codes(o)).toEqual([
      ["SYNTHETIC-A", "start_uncertain"],
      ["SYNTHETIC-B", "in_force"],
    ]);
    expect(o.uncertainStarts).toEqual([{ versionCode: "SYNTHETIC-B", from: "2026-02-01", until: "2026-03-01", previousVersionCode: "SYNTHETIC-A" }]);
    expect(o.multipleVersionsNote).toMatch(/SYNTHETIC-B started on a day between 1 Feb 2026 and 28 Feb 2026/);
    expect(o.multipleVersionsNote).toMatch(/never blended/);
    expect(o.coverage).toBeNull();
    // Each version uses only its own rates: A has no fixed charge at 150 units, B does.
    expect(o.estimates[0].lines.some((l) => l.kind === "fixed")).toBe(false);
    expect(o.estimates[1].lines.some((l) => l.kind === "fixed")).toBe(true);
  });

  it("a cycle starting in January and ending in February is shown under both", () => {
    const o = feb("2026-01-15", "2026-02-14", "2026-02");
    expect(codes(o)).toEqual([
      ["SYNTHETIC-A", "in_force"],
      ["SYNTHETIC-B", "in_force"],
    ]);
    expect(o.uncertainStarts).toHaveLength(1);
    expect(o.multipleVersionsNote).toMatch(/shown under SYNTHETIC-A and SYNTHETIC-B separately/);
  });

  it("a cycle starting in February and ending in March is shown under both", () => {
    const o = feb("2026-02-20", "2026-03-20", "2026-03");
    expect(codes(o)).toEqual([
      ["SYNTHETIC-A", "start_uncertain"],
      ["SYNTHETIC-B", "in_force"],
    ]);
  });

  it("a January cycle billed in February is shown under both (the billing month touches the window)", () => {
    const o = feb("2026-01-01", "2026-01-31", "2026-02");
    expect(codes(o)).toEqual([
      ["SYNTHETIC-A", "in_force"],
      ["SYNTHETIC-B", "start_uncertain"],
    ]);
  });

  it("a cycle after the window uses the later version only", () => {
    expect(codes(feb("2026-03-01", "2026-03-31", "2026-04"))).toEqual([["SYNTHETIC-B", "in_force"]]);
  });
});

// SYNTHETIC-B ends 2027-01-13 (where Annex-B-1 would begin) and has no approved successor.
describe("estimate engine: a period crossing the end of the last approved tariff", () => {
  it("estimates the covered days only, never the old rates for the missing days, and lists what is missing", () => {
    const o = estimated(estimateBill(data, input({ period: { start: "2026-12-24", end: "2027-01-23" }, billingMonth: "2027-01" })));
    expect(o.coverage).toEqual({
      periodDays: 30,
      coveredDays: 20,
      covered: [{ from: "2026-12-24", to: "2027-01-13" }],
      missing: [{ from: "2027-01-13", to: "2027-01-23", days: 10, approxUnits: "50" }],
    });
    const e = o.estimates[0];
    expect(o.estimates).toHaveLength(1);
    // Slab from all 150 units (101-200, rate 6.00); each line is 20/30 of the full-period amount.
    expect(e.lines.map((l) => [l.kind, l.quantity, l.rate, l.amountPaisa, l.share])).toEqual([
      ["energy", "150", "6.00", 60_000, { days: 20, ofDays: 30 }],
      ["fixed", "2", "80.00", 10_667, { days: 20, ofDays: 30 }],
      ["adjustment", "150", "0.5000", 5_000, { days: 20, ofDays: 30 }],
    ]);
    expect(e.chargesBeforeTaxesPaisa).toBe(75_667);
    expect(e.derivedRules).toContain("partial_coverage");
    expect(o.notIncluded[0]).toMatchObject({ code: "UNCOVERED_2027-01-13", label: "Usage from 13 Jan 2027 to 22 Jan 2027 (10 days, about 50 units)" });
    expect(o.notIncluded[0].reason).toMatch(/no approved tariff covers these dates/);
  });

  it("also handles a gap at the start (before the first approved tariff)", () => {
    const o = estimated(estimateBill(data, input({ period: { start: "2025-12-15", end: "2026-01-14" }, billingMonth: "2026-01" })));
    expect(o.coverage).toMatchObject({ coveredDays: 13, missing: [{ from: "2025-12-15", to: "2026-01-01", days: 17 }] });
  });

  it("gives no estimate when no day of the period is covered", () => {
    expect(estimateBill(data, input({ period: { start: "2027-02-01", end: "2027-03-01" }, billingMonth: "2027-03" }))).toMatchObject({
      status: "unavailable",
      reason: "no_approved_tariff",
      message: expect.stringMatching(/from 1 Feb 2027 to 28 Feb 2027/),
    });
  });
});

describe("estimate engine: a partly covered cycle takes its slab and status from the WHOLE cycle", () => {
  // 28 days, 2027-01-05 to 2027-02-02, billed in February (28 days: not a long period, nothing pro-rated).
  // SYNTHETIC-B (LESCO) covers only 2027-01-05..2027-01-12: 8 of 28 days.
  const period = { period: { start: "2027-01-05", end: "2027-02-02" }, billingMonth: "2027-02" };

  it("prices 210 units in the 201–300 slab, then keeps 8/28 — never the lower slab of the covered share (60 units)", () => {
    const o = estimated(estimateBill(data, input({ ...period, ...units("210") })));
    expect(o.coverage).toMatchObject({ periodDays: 28, coveredDays: 8, missing: [{ from: "2027-01-13", to: "2027-02-02", days: 20, approxUnits: "150" }] });
    const e = only(o);
    expect(e.billedUnits).toBe("210");
    expect(e.lines.map((l) => [l.kind, l.label, l.quantity, l.rate, l.amountPaisa])).toEqual([
      ["energy", "Energy (201–300 units)", "210", "7.00", 42_000], // 210 × 7.00 × 8/28
      ["fixed", "Fixed charge (sanctioned load)", "2", "90.00", 5_143], // 2 × 90.00 × 8/28
    ]);
    expect(e.chargesBeforeTaxesPaisa).toBe(47_143);
    // Pricing the covered share (60 units) on its own would use 0–100 units: 60 × 5.00 + 2 × 70.00 = Rs 440.00.
    expect(e.chargesBeforeTaxesPaisa).not.toBe(44_000);
  });

  it("a protected user with 210 units in the cycle is priced as unprotected, though the covered share is only 60 units", () => {
    const e = only(estimateBill(data, input({ ...period, ...units("210") }, { residentialStatus: "protected" })));
    expect(e.rateClass).toBe("unprotected");
    expect(e.derivedRules).toEqual(expect.arrayContaining(["protected_above_limit", "partial_coverage"]));
    expect(e.chargesBeforeTaxesPaisa).toBe(47_143);
  });

  it("a protected user with 190 units stays protected, with both telescopic blocks, reduced to 8/28", () => {
    const e = only(estimateBill(data, input({ ...period, ...units("190") }, { residentialStatus: "protected" })));
    expect(e.rateClass).toBe("protected");
    expect(e.lines.map((l) => [l.label, l.quantity, l.amountPaisa])).toEqual([
      ["Energy (0–100 units)", "100", 8_571],
      ["Energy (101–200 units)", "90", 10_286],
      ["Fixed charge (sanctioned load)", "2", 3_429],
    ]);
  });
});

describe("estimate engine: K-Electric is not cut off where Annex-B-1 would begin", () => {
  const crossing = { period: { start: "2026-12-24", end: "2027-01-23" }, billingMonth: "2027-01" };

  it("covers every day after 2027-01-13 for K-Electric (its V2 is open-ended)", () => {
    const o = estimated(estimateBill(data, input({ ...crossing, providerId: K_ELECTRIC })));
    expect(o.coverage).toBeNull();
    expect(o.notIncluded.some((i) => i.code.startsWith("UNCOVERED_"))).toBe(false);
    expect(only(o)).toMatchObject({ version: { code: "SYNTHETIC-B", effectiveTo: null }, chargesBeforeTaxesPaisa: 113_500 });
  });

  it("while an XWDISCO (LESCO) on the same dates shows the gap", () => {
    const o = estimated(estimateBill(data, input(crossing)));
    expect(o.coverage).toMatchObject({ coveredDays: 20, missing: [{ from: "2027-01-13" }] });
  });

  it("stores the end date for every XWDISCO and none for K-Electric", () => {
    const ends = new Map(data.versions.filter((v) => v.code === "SYNTHETIC-B").map((v) => [v.providerId, v.effectiveTo]));
    expect(ends.get(K_ELECTRIC)).toBeNull();
    for (const [providerId, end] of ends) if (providerId !== K_ELECTRIC) expect(end).toBe("2027-01-13");
  });
});

describe("estimate engine: versions with identical results are shown once", () => {
  it("one card naming both versions when the lines and total are the same", () => {
    // Lifeline rates and the absence of fixed charges are the same in SYNTHETIC-A and -B.
    const o = estimated(
      estimateBill(
        data,
        input({ period: { start: "2026-02-02", end: "2026-02-28" }, billingMonth: "2026-03", ...units("80") }, { residentialStatus: "lifeline", sanctionedLoadKw: "1.00" }),
      ),
    );
    expect(o.estimates).toHaveLength(1);
    const e = o.estimates[0];
    expect([e.version.code, ...e.sameAs.map((s) => s.version.code)]).toEqual(["SYNTHETIC-A", "SYNTHETIC-B"]);
    expect(e.sameAs[0].shownBecause).toBe("in_force");
    expect(e.lines.map((l) => [l.label, l.amountPaisa])).toEqual([["Energy (51–100 units)", 16_000]]);
    expect(e.derivedRules).toContain("effective_date_derived");
    expect(o.multipleVersionsNote).toMatch(/SYNTHETIC-A and SYNTHETIC-B give the same lines and total for it, so one estimate is shown/);
    expect(o.multipleVersionsNote).not.toMatch(/separately/);
  });

  it("two cards when they differ", () => {
    const o = estimated(estimateBill(data, input({ period: { start: "2026-02-02", end: "2026-02-28" }, billingMonth: "2026-03" })));
    expect(o.estimates).toHaveLength(2);
    expect(o.estimates.every((e) => e.sameAs.length === 0)).toBe(true);
  });
});

describe("estimate engine: protected status above 200 units", () => {
  it("estimates at unprotected rates, labelled a derived rule, and explains why", () => {
    const e = only(estimateBill(data, input(units("250"), { residentialStatus: "protected" })));
    expect(e.rateClass).toBe("unprotected");
    expect(e.lines.map((l) => [l.kind, l.quantity, l.rate])).toEqual([
      ["energy", "250", "7.00"],
      ["fixed", "2", "90.00"],
      ["adjustment", "250", "0.5000"],
    ]);
    expect(e.derivedRules).toContain("protected_above_limit");
    expect(e.notes.join(" ")).toMatch(/protected consumers as using up to 200 units a month, so this estimate uses unprotected rates/);
  });

  it("keeps protected rates at exactly 200 units", () => {
    const e = only(estimateBill(data, input(units("200"), { residentialStatus: "protected" })));
    expect(e.rateClass).toBe("protected");
    expect(e.derivedRules).not.toContain("protected_above_limit");
  });
});

describe("estimate engine: long periods, billing-month days versus the manual's 30 days", () => {
  it("notes the 30-day result when the total differs", () => {
    // 309 units over 33 days, billed in December (31 days): 290 units; with 30 days: 281 units, same slab.
    const e = only(estimateBill(data, input({ ...units("309"), period: { start: "2026-11-01", end: "2026-12-04" } })));
    const note = e.notes.find((n) => /Consumer Service Manual/.test(n));
    expect(note).toMatch(/31 days of the billing month \(used here\)/);
    expect(note).toMatch(/bills 281 units and gives Rs 2,287\.50 before taxes instead of Rs 2,355\.00/);
    expect(note).not.toMatch(/different slab/);
  });

  it("says so when the 30-day method lands in a different slab", () => {
    // 320 x 31/33 = 301 units (301-400); 320 x 30/33 = 291 units (201-300).
    const e = only(estimateBill(data, input({ ...units("320"), period: { start: "2026-11-01", end: "2026-12-04" } })));
    expect(e.notes.join(" ")).toMatch(/bills 291 units, in a different slab,/);
  });

  it("adds no note when the period is not long", () => {
    const e = only(estimateBill(data, input()));
    expect(e.notes.some((n) => /Consumer Service Manual/.test(n))).toBe(false);
  });
});

describe("estimate engine: taxes", () => {
  it("shows no sales tax line for an excluded provider (TESCO) and says why", () => {
    const outcome = estimated(estimateBill(data, input({ providerId: TESCO })));
    expect(outcome.estimates[0].salesTax).toBeNull();
    expect(outcome.notIncluded.find((i) => i.code === "SALES_TAX")?.reason).toMatch(/TESCO/);
  });

  it("lists sales tax as not included when there is no approved rule", () => {
    const noTax: TariffData = { ...data, taxRules: [] };
    const outcome = estimated(estimateBill(noTax, input()));
    expect(outcome.estimates[0].salesTax).toBeNull();
    expect(outcome.notIncluded.map((i) => i.code)).toContain("SALES_TAX");
    expect(outcome.estimates[0].notes).toEqual([]);
  });

  it("shows the income tax note only near or above its threshold", () => {
    // 40 units x 5.00 + 70 x 2 + 20 QTA = 360.00, + 10% = 396.00: far below the synthetic Rs 1,000 threshold.
    expect(only(estimateBill(data, input(units("40")))).notes).toEqual([]);
  });
});

describe("exact arithmetic", () => {
  it("rounds each amount half away from zero to the paisa", () => {
    expect(toPaisaRounded(mustScaled("0.005"))).toBe(1);
    expect(toPaisaRounded(mustScaled("0.00499999"))).toBe(0);
    expect(toPaisaRounded(mustScaled("-0.005"))).toBe(-1);
    expect(format(roundTo(mustScaled("2.5"), 0))).toBe("3");
  });

  it("multiplies and divides without floating point", () => {
    expect(format(mulDivRound(mustScaled("309"), mustScaled("31"), mustScaled("33"), 0))).toBe("290");
    expect(format(mulDivRound(mustScaled("0.1"), mustScaled("0.2"), mustScaled("1"), 2))).toBe("0.02");
    expect(format(mulDivRound(mustScaled("1135"), mustScaled("10"), mustScaled("100"), 2))).toBe("113.5");
  });
});
