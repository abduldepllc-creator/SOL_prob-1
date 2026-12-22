import { describe, expect, it } from "vitest";

import type { MeterForUsage, ReadingForUsage, ReadingValue } from "@/domain/readings/types";
import { computeIntervals } from "@/domain/readings/usage";
import { checkReading } from "@/domain/readings/validation";
import { MS_PER_DAY } from "@/domain/shared/time";

const meter: MeterForUsage = { id: "m1", multiplier: "1.0000", meteringMode: "standard", installedAt: "2026-01-01", removedAt: null };
const touMeter: MeterForUsage = { ...meter, meteringMode: "time_of_use" };
const now = Date.parse("2026-02-01T12:00:00Z");

const total = (value: string, rolledOver = false, dialDigits: number | null = null): ReadingValue => ({
  register: "total",
  value,
  rolledOver,
  dialDigits,
});

function r(id: string, readAt: string, value: string, extra: Partial<ReadingForUsage> = {}): ReadingForUsage {
  return { id, meterId: "m1", readAt, kind: "regular", status: "confirmed", supersedesId: null, values: [total(value)], ...extra };
}

const history = [r("a", "2026-01-05T05:00:00.000Z", "1000.00"), r("b", "2026-01-25T05:00:00.000Z", "1200.00")];

function check(readAt: string, values: ReadingValue[], extra: { supersedesId?: string; readings?: ReadingForUsage[]; m?: MeterForUsage } = {}) {
  return checkReading({
    meter: extra.m ?? meter,
    meterReadings: extra.readings ?? history,
    candidate: { readAt, values, supersedesId: extra.supersedesId ?? null },
    now,
  });
}

const codes = (result: ReturnType<typeof check>) => result.errors.map((e) => e.code);

describe("reading validation", () => {
  it("accepts a normal reading and reports units since the previous one", () => {
    const result = check("2026-01-30T05:00:00.000Z", [total("1250.00")]);
    expect(result.errors).toEqual([]);
    expect(result.previous?.id).toBe("b");
    expect(result.unitsSincePrevious).toBe("50.000000");
  });

  it("rejects future readings (with a small clock tolerance)", () => {
    expect(codes(check("2026-02-02T05:00:00.000Z", [total("1300.00")]))).toContain("future");
    expect(codes(check("2026-02-01T12:03:00.000Z", [total("1300.00")]))).not.toContain("future");
  });

  it("rejects a duplicate timestamp on the same meter", () => {
    expect(codes(check("2026-01-25T05:00:00.000Z", [total("1200.00")]))).toContain("duplicate_time");
  });

  it("allows the same timestamp when correcting that reading", () => {
    const result = check("2026-01-25T05:00:00.000Z", [total("1190.00")], { supersedesId: "b" });
    expect(result.errors).toEqual([]);
    expect(result.previous?.id).toBe("a");
  });

  it("checks a backdated reading against both the previous and the next readings", () => {
    const ok = check("2026-01-15T05:00:00.000Z", [total("1100.00")]);
    expect(ok.errors).toEqual([]);
    expect(ok.previous?.id).toBe("a");
    expect(ok.next?.id).toBe("b");

    expect(codes(check("2026-01-15T05:00:00.000Z", [total("1250.00")]))).toContain("higher_than_next");
    expect(check("2026-01-15T05:00:00.000Z", [total("900.00")]).lowerThanPrevious).toEqual(["total"]);
  });

  it("blocks normal confirmation when lower than the previous reading", () => {
    const result = check("2026-01-30T05:00:00.000Z", [total("1150.00")]);
    expect(result.lowerThanPrevious).toEqual(["total"]);
    expect(result.unitsSincePrevious).toBeNull();
  });

  it("accepts a rollover only with valid dial digits and a lower value", () => {
    const readings = [r("a", "2026-01-05T05:00:00.000Z", "99990.00")];
    const ok = check("2026-01-10T05:00:00.000Z", [total("15.00", true, 5)], { readings });
    expect(ok.errors).toEqual([]);
    expect(ok.lowerThanPrevious).toEqual([]);
    expect(ok.unitsSincePrevious).toBe("25.000000");

    expect(codes(check("2026-01-10T05:00:00.000Z", [total("15.00", true, 3)], { readings }))).toContain("invalid_rollover");
    // Previous value does not fit on a 4-digit dial.
    expect(codes(check("2026-01-10T05:00:00.000Z", [total("15.00", true, 4)], { readings }))).toContain("invalid_rollover");
    // Not actually lower.
    expect(codes(check("2026-01-10T05:00:00.000Z", [total("99995.00", true, 5)], { readings }))).toContain("invalid_rollover");
    // No previous reading to roll over from.
    expect(codes(check("2026-01-10T05:00:00.000Z", [total("15.00", true, 5)], { readings: [] }))).toContain("invalid_rollover");
  });

  it("requires exactly the registers of the meter's metering mode", () => {
    expect(codes(check("2026-01-30T05:00:00.000Z", [total("1250.00")], { m: touMeter, readings: [] }))).toContain("registers_mismatch");
    const peak: ReadingValue = { register: "peak", value: "10.00", rolledOver: false, dialDigits: null };
    const offPeak: ReadingValue = { register: "off_peak", value: "20.00", rolledOver: false, dialDigits: null };
    expect(check("2026-01-30T05:00:00.000Z", [peak, offPeak], { m: touMeter, readings: [] }).errors).toEqual([]);
    expect(codes(check("2026-01-30T05:00:00.000Z", [peak], { m: touMeter, readings: [] }))).toContain("registers_mismatch");
  });

  it("rejects readings outside the meter's installed period (Karachi dates)", () => {
    // 18:30Z on Dec 31 is 23:30 Dec 31 in Karachi: before installation on Jan 1.
    expect(codes(check("2025-12-31T18:30:00.000Z", [total("10.00")], { readings: [] }))).toContain("before_meter_installed");
    // 19:30Z on Dec 31 is 00:30 Jan 1 in Karachi: allowed.
    expect(codes(check("2025-12-31T19:30:00.000Z", [total("10.00")], { readings: [] }))).not.toContain("before_meter_installed");
    const removed = { ...meter, removedAt: "2026-01-20" };
    expect(codes(check("2026-01-21T05:00:00.000Z", [total("1300.00")], { m: removed, readings: [] }))).toContain("after_meter_removed");
  });

  it("flags an unusually high change for review without making it an error", () => {
    const values = ["1000.00", "1010.00", "1020.00", "1030.00"];
    const readings = values.map((value, i) =>
      r(`h${i}`, new Date(Date.parse("2026-01-10T05:00:00Z") + i * MS_PER_DAY).toISOString(), value),
    );
    const recentIntervals = computeIntervals(readings, [meter]);
    const result = checkReading({
      meter,
      meterReadings: readings,
      candidate: { readAt: "2026-01-14T05:00:00.000Z", values: [total("1130.00")] },
      now,
      recentIntervals,
    });
    expect(result.errors).toEqual([]);
    expect(result.unusual).toBe(true);
  });
});
