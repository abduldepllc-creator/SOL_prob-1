import { describe, expect, it } from "vitest";

import {
  isValidReferenceNumber,
  maskReferenceNumber,
  normalizeReferenceNumber,
  referenceNumberLast4,
} from "@/domain/connections/reference-number";
import { METERING_MODES, registersForMeteringMode } from "@/domain/connections/types";

describe("reference numbers", () => {
  it("normalizes spacing, hyphens and case", () => {
    expect(normalizeReferenceNumber("12 34567 1234567 u")).toBe("12345671234567U");
    expect(normalizeReferenceNumber("0400-1234-5678")).toBe("040012345678");
  });

  it("validates structure, not provider-specific formats", () => {
    expect(isValidReferenceNumber("12345671234567U")).toBe(true);
    expect(isValidReferenceNumber("ABC")).toBe(false);
    expect(isValidReferenceNumber("ABCDEFGH")).toBe(false); // needs digits
    expect(isValidReferenceNumber("1234#5678")).toBe(false);
    expect(isValidReferenceNumber("1".repeat(25))).toBe(false);
  });

  it("masks all but the last four characters", () => {
    expect(maskReferenceNumber(referenceNumberLast4("12345671234567U"))).toBe("•••• •••• 567U");
  });
});

describe("meter registers", () => {
  it("maps each metering mode to the registers a reading must capture", () => {
    expect(registersForMeteringMode("standard")).toEqual(["total"]);
    expect(registersForMeteringMode("time_of_use")).toEqual(["peak", "off_peak"]);
    for (const mode of METERING_MODES) {
      expect(registersForMeteringMode(mode).length).toBeGreaterThan(0);
    }
  });
});
