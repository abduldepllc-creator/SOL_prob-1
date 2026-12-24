import { describe, expect, it } from "vitest";

import { APPROVED_TARIFF_DATA } from "@/data/reference/approved-tariffs";
import { adjustmentTreatment, estimateBill, type EstimateInput } from "@/domain/tariffs/estimate";

/**
 * Exemptions and coverage of the owner-approved real rows (round 5). Amounts
 * come from the engine; these tests check WHICH lines appear, not totals.
 */
const LESCO = "b1000000-0000-4000-8000-000000000001";
const K_ELECTRIC = "b1000000-0000-4000-8000-000000000002";
const TESCO = "b1000000-0000-4000-8000-000000000011";
const RESIDENTIAL = "c1000000-0000-4000-8000-000000000001";
const data = APPROVED_TARIFF_DATA!;

function input(o: Partial<EstimateInput>, connection: Partial<EstimateInput["connection"]> = {}): EstimateInput {
  return {
    providerId: LESCO,
    category: { id: RESIDENTIAL, sector: "residential" },
    connection: { meterType: "single_phase", sanctionedLoadKw: "2.00", residentialStatus: "unprotected", isPrepaid: false, hasNetMetering: false, ...connection },
    meteringMode: "standard",
    period: { start: "2026-11-24", end: "2026-12-24" },
    billingMonth: "2026-12",
    units: { kind: "total", total: "150" },
    mdiKw: null,
    ...o,
  };
}

function estimated(i: EstimateInput) {
  const outcome = estimateBill(data, i);
  if (outcome.status !== "estimated") throw new Error(`${outcome.reason}: ${outcome.message}`);
  return outcome;
}

const adjustmentLabels = (i: EstimateInput) =>
  estimated(i)
    .estimates.flatMap((e) => e.lines)
    .filter((l) => l.kind === "adjustment")
    .map((l) => l.label);

const lifeline = { residentialStatus: "lifeline" as const, sanctionedLoadKw: "1.00" };
const november = { period: { start: "2026-10-24", end: "2026-11-23" }, billingMonth: "2026-11" };
const january = { period: { start: "2026-12-10", end: "2027-01-09" }, billingMonth: "2027-01" };

describe("QTA exemptions (S.R.O. 1501 and 2356: lifeline, prepaid and incremental package excluded)", () => {
  it("is charged to a protected user in November 2026 (QTA 0.5194) and December 2026 (QTA 1.1948)", () => {
    const nov = estimated(input({ ...november, units: { kind: "total", total: "150" } }, { residentialStatus: "protected" }));
    const qtaNov = nov.estimates[0].lines.find((l) => l.kind === "adjustment" && l.label.startsWith("Quarterly"));
    expect(qtaNov?.rate).toBe("0.5194");
    const dec = estimated(input({}, { residentialStatus: "protected" }));
    const qtaDec = dec.estimates[0].lines.find((l) => l.kind === "adjustment" && l.label.startsWith("Quarterly"));
    expect(qtaDec?.rate).toBe("1.1948");
  });

  it("is not charged to a lifeline user in November or December 2026", () => {
    for (const when of [november, {}]) {
      const labels = adjustmentLabels(input({ ...when, units: { kind: "total", total: "80" } }, lifeline));
      expect(labels.some((l) => l.startsWith("Quarterly"))).toBe(false);
    }
  });

  it("every approved QTA row exempts lifeline and prepaid users", () => {
    const qta = data.adjustments.filter((a) => a.kind === "quarterly_adjustment");
    expect(qta.map((a) => a.rate).sort()).toEqual(["0.5194", "1.1948"]);
    for (const a of qta) {
      expect(a.exemptions).toEqual(expect.arrayContaining(["lifeline", "prepaid"]));
      expect(adjustmentTreatment(a, { residentialStatus: "lifeline", isPrepaid: false }, false).treatment).toBe("exempt");
      expect(adjustmentTreatment(a, { residentialStatus: "unprotected", isPrepaid: true }, false).treatment).toBe("exempt");
      expect(adjustmentTreatment(a, { residentialStatus: "protected", isPrepaid: false }, false).treatment).toBe("charged");
    }
  });

  it("a prepaid user gets no estimate at all, so no QTA line", () => {
    const outcome = estimateBill(data, input({}, { isPrepaid: true }));
    expect(outcome.status).toBe("unavailable");
    if (outcome.status === "unavailable") expect(outcome.reason).toBe("prepaid");
  });
});

describe("FFCA for lifeline users", () => {
  it("December 2026: exempt (NEPRA FCA decision for October 2026, para 31(c)) — no FFCA line, not listed as missing", () => {
    const outcome = estimated(input({ units: { kind: "total", total: "80" } }, lifeline));
    expect(outcome.estimates[0].lines.some((l) => l.label.startsWith("Fuel"))).toBe(false);
    expect(outcome.notIncluded.some((n) => n.code.includes("FFCA"))).toBe(false);
  });

  it("January 2027: unconfirmed (S.R.O. 2353 names no exempt group) — not charged, listed as not included", () => {
    const outcome = estimated(input({ ...january, units: { kind: "total", total: "80" } }, lifeline));
    expect(outcome.estimates.flatMap((e) => e.lines).some((l) => l.label.startsWith("Fuel"))).toBe(false);
    const item = outcome.notIncluded.find((n) => n.code === "fuel_charges_adjustment:FFCA-2027-01-02");
    expect(item?.reason).toBe("Not included: no official source confirms whether lifeline consumers pay it in this billing month.");
  });

  it("January 2027: an unprotected user is charged FFCA 2.86", () => {
    const outcome = estimated(input({ ...january, providerId: K_ELECTRIC }, { residentialStatus: "unprotected" }));
    const ffca = outcome.estimates[0].lines.find((l) => l.label.startsWith("Fuel"));
    expect(ffca?.rate).toBe("2.8600");
  });
});

describe("other approved rules", () => {
  it("lists the unverified minimum charge for lifeline users instead of using a value", () => {
    const outcome = estimated(input({ units: { kind: "total", total: "20" } }, lifeline));
    expect(outcome.notIncluded.find((n) => n.code === "MINIMUM_CHARGE")).toBeDefined();
  });

  it("charges sales tax at 18% except for TESCO", () => {
    expect(estimated(input({})).estimates[0].salesTax?.ratePercent).toBe("18.0000");
    expect(estimated(input({ providerId: TESCO })).estimates[0].salesTax).toBeNull();
  });

  it("shows the income tax note only from July 2026, near Rs 25,000", () => {
    const big = { units: { kind: "total" as const, total: "700" } };
    const before = estimated(input({ ...big, period: { start: "2026-05-24", end: "2026-06-23" }, billingMonth: "2026-06" }, { sanctionedLoadKw: "4.00" }));
    expect(before.estimates[0].notes.some((n) => n.startsWith("Income tax"))).toBe(false);
    const after = estimated(input({ ...big, period: { start: "2026-07-24", end: "2026-08-23" }, billingMonth: "2026-08" }, { sanctionedLoadKw: "4.00" }));
    expect(after.estimates[0].notes.some((n) => n.startsWith("Income tax"))).toBe(true);
  });

  it("refuses V1 time-of-use for the XWDISCOs (peak and off-peak cells unreadable) but estimates it for K-Electric", () => {
    const tou = { meteringMode: "time_of_use" as const, units: { kind: "time_of_use" as const, peak: "100", offPeak: "300" }, mdiKw: "5.00", period: { start: "2026-01-01", end: "2026-01-31" }, billingMonth: "2026-01" };
    const conn = { sanctionedLoadKw: "8.00", meterType: "three_phase" as const, residentialStatus: null };
    const xw = estimateBill(data, input(tou, conn));
    expect(xw.status).toBe("unavailable");
    if (xw.status === "unavailable") expect(xw.reason).toBe("tariff_incomplete");
    expect(estimateBill(data, input({ ...tou, providerId: K_ELECTRIC }, conn)).status).toBe("estimated");
  });
});

describe("V3 stays draft: cycles running past 13 January 2027", () => {
  it("are not loaded", () => {
    expect(data.versions.some((v) => v.code.includes("V3"))).toBe(false);
  });

  it("an XWDISCO cycle into late January shows the partial-coverage message", () => {
    const outcome = estimated(input({ period: { start: "2026-12-24", end: "2027-01-23" }, billingMonth: "2027-01", units: { kind: "total", total: "300" } }));
    expect(outcome.coverage?.missing).toEqual([expect.objectContaining({ from: "2027-01-13", to: "2027-01-23", days: 10 })]);
    expect(outcome.notIncluded[0].label).toBe("Usage from 13 Jan 2027 to 22 Jan 2027 (10 days, about 100 units)");
    expect(outcome.estimates[0].derivedRules).toContain("partial_coverage");
  });

  it("a K-Electric cycle over the same days is fully covered (V2 has no end date)", () => {
    const outcome = estimated(input({ providerId: K_ELECTRIC, period: { start: "2026-12-24", end: "2027-01-23" }, billingMonth: "2027-01", units: { kind: "total", total: "300" } }));
    expect(outcome.coverage).toBeNull();
  });
});

describe("Karachi municipal charge (MUCT)", () => {
  it("is listed as not included for K-Electric only, never calculated, with the cantonment note", () => {
    const ke = estimated(input({ providerId: K_ELECTRIC }));
    const item = ke.notIncluded.find((n) => n.code === "MUCT");
    expect(item?.label).toBe("Karachi municipal charge (MUCT)");
    expect(item?.reason).toMatch(/cantonment areas/);
    expect(ke.estimates.flatMap((e) => e.lines).some((l) => /MUCT|municipal/i.test(l.label))).toBe(false);
    expect(estimated(input({})).notIncluded.some((n) => n.code === "MUCT")).toBe(false);
  });
});
