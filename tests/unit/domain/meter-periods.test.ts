import { describe, expect, it } from "vitest";

import { findOverlappingMeter, meterPeriodsOverlap, nextFreeInstallDate } from "@/domain/connections/meter-periods";

const p = (installedAt: string | null, removedAt: string | null) => ({ installedAt, removedAt });

describe("meter periods (mirrors meters_no_overlapping_periods)", () => {
  it("treats the replacement day as belonging to the new meter (half-open ranges)", () => {
    expect(meterPeriodsOverlap(p("2026-01-01", "2026-06-30"), p("2026-06-30", null))).toBe(false);
    expect(meterPeriodsOverlap(p("2026-01-01", "2026-07-01"), p("2026-06-30", null))).toBe(true);
  });

  it("treats unknown dates as unbounded", () => {
    expect(meterPeriodsOverlap(p(null, "2026-06-30"), p("2026-06-30", null))).toBe(false);
    expect(meterPeriodsOverlap(p(null, "2026-07-01"), p("2026-06-30", null))).toBe(true);
    expect(meterPeriodsOverlap(p(null, null), p("2020-01-01", "2020-02-01"))).toBe(true);
    expect(meterPeriodsOverlap(p(null, "2020-01-01"), p(null, null))).toBe(true);
  });

  it("ignores empty ranges, as PostgreSQL does", () => {
    expect(meterPeriodsOverlap(p("2026-03-01", "2026-03-01"), p(null, null))).toBe(false);
  });

  it("is symmetric", () => {
    const cases = [p(null, "2026-01-01"), p("2025-06-01", "2026-02-01"), p("2026-01-01", null), p("2026-02-01", null)];
    for (const a of cases) for (const b of cases) expect(meterPeriodsOverlap(a, b)).toBe(meterPeriodsOverlap(b, a));
  });

  it("finds an overlapping meter only on the same connection and never the meter itself", () => {
    const meters = [
      { id: "m1", connectionId: "c1", ...p(null, "2026-06-30") },
      { id: "m2", connectionId: "c2", ...p(null, null) },
    ];
    expect(findOverlappingMeter(meters, { id: "new", connectionId: "c1", ...p("2026-06-30", null) })).toBeUndefined();
    expect(findOverlappingMeter(meters, { id: "new", connectionId: "c1", ...p("2026-06-01", null) })?.id).toBe("m1");
    expect(findOverlappingMeter(meters, { id: "m1", connectionId: "c1", ...p(null, "2026-06-30") })).toBeUndefined();
  });

  it("starts a new meter where the last removed meter ended", () => {
    expect(nextFreeInstallDate([])).toBeNull();
    expect(nextFreeInstallDate([p(null, "2025-01-01"), p("2025-01-01", "2026-06-30")])).toBe("2026-06-30");
  });
});
