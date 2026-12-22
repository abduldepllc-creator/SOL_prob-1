import { describe, expect, it } from "vitest";

import {
  compareDecimal,
  formatDecimal,
  isPositiveDecimal,
  METER_MULTIPLIER_SPEC,
  parseDecimal,
  SANCTIONED_LOAD_KW_SPEC,
  toScaledBigInt,
} from "@/domain/shared/decimal";

describe("fixed-point decimals", () => {
  it("normalizes to the column scale", () => {
    expect(parseDecimal("5", SANCTIONED_LOAD_KW_SPEC)).toBe("5.00");
    expect(parseDecimal("7.5", SANCTIONED_LOAD_KW_SPEC)).toBe("7.50");
    expect(parseDecimal("007.50", SANCTIONED_LOAD_KW_SPEC)).toBe("7.50");
    expect(parseDecimal("1", METER_MULTIPLIER_SPEC)).toBe("1.0000");
    expect(parseDecimal("2.500000", METER_MULTIPLIER_SPEC)).toBe("2.5000");
  });

  it("rejects values that would need rounding or overflow the column", () => {
    expect(parseDecimal("7.555", SANCTIONED_LOAD_KW_SPEC)).toBeNull();
    expect(parseDecimal("1234567", SANCTIONED_LOAD_KW_SPEC)).toBeNull();
    expect(parseDecimal("-1", SANCTIONED_LOAD_KW_SPEC)).toBeNull();
    expect(parseDecimal("1e3", SANCTIONED_LOAD_KW_SPEC)).toBeNull();
    expect(parseDecimal("", SANCTIONED_LOAD_KW_SPEC)).toBeNull();
  });

  it("compares using scaled integers", () => {
    expect(toScaledBigInt("0.30", 2)).toBe(BigInt(30));
    expect(compareDecimal("0.10", "0.20", 2)).toBe(-1);
    expect(compareDecimal("5.00", "5.00", 2)).toBe(0);
    expect(isPositiveDecimal("0.00", 2)).toBe(false);
    expect(isPositiveDecimal("0.01", 2)).toBe(true);
  });

  it("formats without insignificant zeros", () => {
    expect(formatDecimal("5.00")).toBe("5");
    expect(formatDecimal("1.2500")).toBe("1.25");
    expect(formatDecimal("10")).toBe("10");
  });
});
