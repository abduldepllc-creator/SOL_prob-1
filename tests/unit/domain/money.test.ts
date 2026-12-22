import { describe, expect, it } from "vitest";

import { addPaisa, formatPaisa, parseRupeesToPaisa, toPaisa } from "@/domain/shared/money";

describe("money (integer paisa)", () => {
  it("parses rupee strings without floating point error", () => {
    expect(parseRupeesToPaisa("1,234.50")).toBe(123450);
    expect(parseRupeesToPaisa("Rs. 980")).toBe(98000);
    expect(parseRupeesToPaisa("PKR 0.1")).toBe(10);
    expect(parseRupeesToPaisa("0.29")).toBe(29); // 0.29 * 100 = 28.999… in floats
    expect(parseRupeesToPaisa("-15.5")).toBe(-1550);
  });

  it("rejects ambiguous or over-precise input", () => {
    for (const input of ["", "abc", "1.234", "1..2", "12,34.5.6", "1e5"]) {
      expect(parseRupeesToPaisa(input)).toBeNull();
    }
  });

  it("adds without drift", () => {
    const values = Array.from({ length: 10 }, () => toPaisa(10)); // ten × Rs 0.10
    expect(addPaisa(...values)).toBe(100);
  });

  it("refuses non-integer paisa", () => {
    expect(() => toPaisa(1.5)).toThrow(RangeError);
  });

  it("formats with grouping and optional paisa", () => {
    expect(formatPaisa(toPaisa(123450), { showPaisa: true })).toBe("Rs 1,234.50");
    expect(formatPaisa(toPaisa(123450))).toBe("Rs 1,235");
    expect(formatPaisa(toPaisa(123449))).toBe("Rs 1,234");
    expect(formatPaisa(toPaisa(-5000), { currency: false })).toBe("-50");
  });
});
