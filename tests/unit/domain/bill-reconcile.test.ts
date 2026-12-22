import { describe, expect, it } from "vitest";

import { reconcileBill } from "@/domain/bills/reconcile";

const base = {
  registers: [{ register: "total" as const, previousReading: "1000.00", currentReading: "1250.00" }],
  unitsBilled: "250.00",
  multiplier: "1.0000",
  amountPayablePaisa: 1_500_000,
  amountAfterDueDatePaisa: 1_650_000,
  lineItems: [{ amountPaisa: 1_200_000 }, { amountPaisa: 350_000 }, { amountPaisa: -50_000 }],
  issueDate: "2026-01-05",
  dueDate: "2026-01-20",
};

const codes = (input: Parameters<typeof reconcileBill>[0]) => reconcileBill(input).map((w) => w.code);

describe("bill reconciliation (warnings only)", () => {
  it("returns no warnings for a consistent bill", () => {
    expect(reconcileBill(base)).toEqual([]);
  });

  it("warns when units do not match the readings, using the multiplier", () => {
    expect(codes({ ...base, unitsBilled: "260.00" })).toEqual(["units_mismatch"]);
    expect(codes({ ...base, multiplier: "2.0000", unitsBilled: "500.00" })).toEqual([]);
  });

  it("sums all registers of a time-of-use bill", () => {
    const registers = [
      { register: "peak" as const, previousReading: "100.00", currentReading: "150.00" },
      { register: "off_peak" as const, previousReading: "400.00", currentReading: "600.00" },
    ];
    expect(codes({ ...base, registers, unitsBilled: "250.00" })).toEqual([]);
    expect(codes({ ...base, registers, unitsBilled: "200.00" })).toEqual(["units_mismatch"]);
  });

  it("skips the units check when readings are incomplete", () => {
    expect(codes({ ...base, registers: [{ register: "total", previousReading: null, currentReading: "1250.00" }] })).toEqual([]);
  });

  it("warns, without blame, when readings decrease", () => {
    const warnings = reconcileBill({ ...base, registers: [{ register: "total", previousReading: "1300.00", currentReading: "1250.00" }] });
    expect(warnings.map((w) => w.code)).toEqual(["readings_decrease"]);
  });

  it("tolerates rounding up to Rs 1 between line items and amount payable", () => {
    expect(codes({ ...base, amountPayablePaisa: 1_500_100 })).toEqual([]);
    expect(codes({ ...base, amountPayablePaisa: 1_500_101, amountAfterDueDatePaisa: null })).toEqual(["line_items_total_mismatch"]);
    expect(codes({ ...base, lineItems: [] })).toEqual([]);
  });

  it("checks the late amount and the dates", () => {
    expect(codes({ ...base, amountAfterDueDatePaisa: 1_400_000 })).toEqual(["after_due_lower"]);
    expect(codes({ ...base, dueDate: "2026-01-01" })).toEqual(["due_before_issue"]);
  });

  it("never says the provider made an error", () => {
    const warnings = reconcileBill({
      ...base,
      unitsBilled: "999.00",
      amountPayablePaisa: 1,
      amountAfterDueDatePaisa: 0,
      dueDate: "2026-01-01",
    });
    expect(warnings.length).toBe(4);
    for (const w of warnings) {
      expect(w.message).not.toMatch(/provider|DISCO|LESCO|overcharg|wrong bill|error in (the|your) bill/i);
    }
  });
});
