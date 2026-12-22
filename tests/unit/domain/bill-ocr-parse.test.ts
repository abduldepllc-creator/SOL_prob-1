import { describe, expect, it } from "vitest";

import { BILL_LAYOUTS } from "@/domain/bills/ocr/layouts";
import { detectLayout, parseBillAmount, parseBillDate, parseBillMonth, parseBillText } from "@/domain/bills/ocr/parse";
import type { TextLine } from "@/domain/bills/ocr/types";

/** SYNTHETIC bill text — not a real bill, layout invented for tests. */
const SYNTHETIC_STANDARD = `
SYNTHETIC TEST BILL - NOT A REAL BILL
LESCO
Reference No: 07 11234 1234567 U
Bill Month: DEC 25
Reading Date: 28-DEC-25
Issue Date: 02-JAN-26
Due Date: 16-JAN-26
Previous Reading: 10,250
Present Reading: 10,560
Units Consumed: 310
Cost of Electricity: 12,400.00
Fixed Charges: 1,000
Fuel Price Adjustment: 850.50
Qtr Tariff Adj: -320
GST: 2,456.00
TV Fee: 35
Payable Within Due Date: Rs. 16,421.50
Payable After Due Date: Rs. 17,662.00
`;

const lines = (text: string, confidence: number | null = null): TextLine[] =>
  text.split("\n").map((t) => ({ text: t, confidence }));

describe("bill text parser (synthetic samples only)", () => {
  it("never claims a layout is verified against a real bill", () => {
    for (const layout of BILL_LAYOUTS) expect(layout.testedOnRealSample).toBe(false);
  });

  it("extracts fields from label: value text", () => {
    const result = parseBillText(lines(SYNTHETIC_STANDARD));
    expect(result.parserId).toBe("lesco");
    expect(result.testedOnRealSample).toBe(false);
    expect(result.referenceNumber.value).toBe("07112341234567U");
    expect(result.billingMonth.value).toBe("2025-12");
    expect(result.readingDate.value).toBe("2025-12-28");
    expect(result.issueDate.value).toBe("2026-01-02");
    expect(result.dueDate.value).toBe("2026-01-16");
    expect(result.unitsBilled.value).toBe("310.00");
    expect(result.amountPayablePaisa.value).toBe(1_642_150);
    expect(result.amountAfterDueDatePaisa.value).toBe(1_766_200);
    expect(result.registers).toEqual([
      {
        register: "total",
        previousReading: expect.objectContaining({ value: "10250.00", status: "found" }),
        currentReading: expect.objectContaining({ value: "10560.00", status: "found" }),
      },
    ]);
    expect(result.lineItems.map((i) => [i.type, i.amountPaisa])).toEqual([
      ["energy", 1_240_000],
      ["fixed_charges", 100_000],
      ["fpa", 85_050],
      ["quarterly_adjustment", -32_000],
      ["taxes", 245_600],
      ["other", 3_500],
    ]);
  });

  it("marks low-confidence OCR fields as uncertain and absent fields as missing", () => {
    const result = parseBillText(lines("Bill Month: DEC 25\nUnits Consumed: 310", 60));
    expect(result.billingMonth.status).toBe("uncertain");
    expect(result.dueDate).toEqual({ value: null, confidence: 0, status: "missing" });
    expect(result.amountPayablePaisa.status).toBe("missing");
  });

  it("reads a value printed on the line below its label, with low confidence", () => {
    const result = parseBillText(lines("DUE DATE\n16/01/2026"));
    expect(result.dueDate.value).toBe("2026-01-16");
    expect(result.dueDate.status).toBe("uncertain");
  });

  it("halves confidence when the same label gives conflicting values", () => {
    const result = parseBillText(lines("Units Consumed: 310\nUnits Consumed: 301"));
    expect(result.unitsBilled.status).toBe("uncertain");
  });

  it("separates peak and off-peak registers on time-of-use bills", () => {
    const text = `Peak Previous Reading: 1,200\nPeak Present Reading: 1,260\nOff-Peak Previous Reading: 5,000\nOff Peak Present Reading: 5,240`;
    const result = parseBillText(lines(text));
    expect(result.registers.map((r) => [r.register, r.previousReading.value, r.currentReading.value])).toEqual([
      ["peak", "1200.00", "1260.00"],
      ["off_peak", "5000.00", "5240.00"],
    ]);
  });

  it("falls back to the generic layout and to the connection's provider", () => {
    expect(detectLayout(lines("Bill Month: DEC 25")).id).toBe("generic");
    expect(detectLayout(lines("Bill Month: DEC 25"), "IESCO").id).toBe("iesco");
    expect(detectLayout(lines("K-ELECTRIC\nBill Month: DEC 25"), "LESCO").id).toBe("k-electric");
  });

  it("does not return the raw text anywhere in its output", () => {
    const result = parseBillText(lines(SYNTHETIC_STANDARD));
    expect(JSON.stringify(result)).not.toContain("SYNTHETIC TEST BILL");
    expect(JSON.stringify(result)).not.toContain("07 11234");
  });

  it("parses date, month and amount formats", () => {
    expect(parseBillDate("05 Jan 2026")).toBe("2026-01-05");
    expect(parseBillDate("05.01.26")).toBe("2026-01-05");
    expect(parseBillDate("2026-01-05")).toBe("2026-01-05");
    expect(parseBillDate("31/02/2026")).toBeNull();
    expect(parseBillMonth("January 2026")).toBe("2026-01");
    expect(parseBillMonth("01/2026")).toBe("2026-01");
    expect(parseBillMonth("XYZ 26")).toBeNull();
    expect(parseBillAmount("Rs. 1,234.5")).toBe(123_450);
    expect(parseBillAmount("(1,200)")).toBe(-120_000);
    expect(parseBillAmount("PKR -300")).toBe(-30_000);
    expect(parseBillAmount("no amount")).toBeNull();
  });
});
