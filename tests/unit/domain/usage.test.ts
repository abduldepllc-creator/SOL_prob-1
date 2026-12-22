import { describe, expect, it } from "vitest";

import type { MeterForUsage, ReadingForUsage, ReadingValue } from "@/domain/readings/types";
import {
  allocateDaily,
  buildUsageSeries,
  computeIntervals,
  effectiveReadings,
  findMissingPeriods,
  formatUnits,
  registerDifference,
  usageTrend,
} from "@/domain/readings/usage";
import { MS_PER_DAY } from "@/domain/shared/time";

const standard: MeterForUsage = { id: "m1", multiplier: "1.0000", meteringMode: "standard", installedAt: "2025-01-01", removedAt: null };
const tou: MeterForUsage = { id: "m2", multiplier: "1.0000", meteringMode: "time_of_use", installedAt: "2025-01-01", removedAt: null };

function v(register: ReadingValue["register"], value: string, rolledOver = false, dialDigits: number | null = null): ReadingValue {
  return { register, value, rolledOver, dialDigits };
}

let seq = 0;
function reading(meterId: string, readAt: string, values: ReadingValue[], extra: Partial<ReadingForUsage> = {}): ReadingForUsage {
  seq += 1;
  return { id: `r${seq}`, meterId, readAt, kind: "regular", status: "confirmed", supersedesId: null, values, ...extra };
}

describe("usage calculations", () => {
  it("treats the first reading as a baseline and computes units per interval", () => {
    const readings = [
      reading("m1", "2026-01-01T05:00:00.000Z", [v("total", "1000.00")]),
      reading("m1", "2026-01-11T05:00:00.000Z", [v("total", "1100.50")]),
    ];
    const intervals = computeIntervals(readings, [standard]);
    expect(intervals).toHaveLength(1);
    expect(intervals[0].units).toBe("100.500000");
    expect(intervals[0].dailyAverage).toBe("10.050000");
    expect(computeIntervals(readings.slice(0, 1), [standard])).toEqual([]);
  });

  it("applies the meter multiplier exactly", () => {
    const meter = { ...standard, multiplier: "40.0000" };
    const readings = [
      reading("m1", "2026-01-01T05:00:00.000Z", [v("total", "10.25")]),
      reading("m1", "2026-01-02T05:00:00.000Z", [v("total", "12.50")]),
    ];
    expect(computeIntervals(readings, [meter])[0].units).toBe("90.000000");
    const fractional = { ...standard, multiplier: "0.3333" };
    expect(computeIntervals(readings, [fractional])[0].units).toBe("0.749925");
  });

  it("sums peak and off-peak registers on time-of-use meters", () => {
    const readings = [
      reading("m2", "2026-01-01T05:00:00.000Z", [v("peak", "500.00"), v("off_peak", "2000.00")]),
      reading("m2", "2026-01-31T05:00:00.000Z", [v("peak", "560.00"), v("off_peak", "2240.00")]),
    ];
    const [interval] = computeIntervals(readings, [tou]);
    expect(interval.registers.map((r) => [r.register, r.units])).toEqual([
      ["peak", "60.000000"],
      ["off_peak", "240.000000"],
    ]);
    expect(interval.units).toBe("300.000000");
    expect(interval.dailyAverage).toBe("10.000000");
  });

  it("uses only confirmed, non-superseded readings (corrections replace originals)", () => {
    const original = reading("m1", "2026-01-11T05:00:00.000Z", [v("total", "1900.00")]);
    const correction = reading("m1", "2026-01-11T05:00:00.000Z", [v("total", "1090.00")], { supersedesId: original.id, kind: "regular" });
    const readings = [
      reading("m1", "2026-01-01T05:00:00.000Z", [v("total", "1000.00")]),
      original,
      correction,
      reading("m1", "2026-01-05T05:00:00.000Z", [v("total", "9999.00")], { status: "unconfirmed" }),
    ];
    expect(effectiveReadings(readings).map((r) => r.id)).not.toContain(original.id);
    const intervals = computeIntervals(readings, [standard]);
    expect(intervals).toHaveLength(1);
    expect(intervals[0].units).toBe("90.000000");
  });

  it("orders backdated readings by reading time, not entry order", () => {
    const readings = [
      reading("m1", "2026-01-01T05:00:00.000Z", [v("total", "1000.00")]),
      reading("m1", "2026-01-21T05:00:00.000Z", [v("total", "1200.00")]),
      reading("m1", "2026-01-11T05:00:00.000Z", [v("total", "1080.00")]), // entered later, backdated
    ];
    expect(computeIntervals(readings, [standard]).map((i) => i.units)).toEqual(["80.000000", "120.000000"]);
  });

  it("handles a dial rollover using the number of dial digits", () => {
    const prev = v("total", "99950.00");
    expect(registerDifference(prev, v("total", "30.00", true, 5))).toBe(8000n); // 80.00 units at scale 2
    expect(registerDifference(prev, v("total", "30.00"))).toBeNull();
    expect(registerDifference(prev, v("total", "30.00", true, null))).toBeNull();
  });

  it("never computes a difference across two meters (replacement)", () => {
    const oldMeter = { ...standard, removedAt: "2026-01-15" };
    const newMeter: MeterForUsage = { id: "m3", multiplier: "1.0000", meteringMode: "standard", installedAt: "2026-01-15", removedAt: null };
    const readings = [
      reading("m1", "2026-01-01T05:00:00.000Z", [v("total", "5000.00")]),
      reading("m1", "2026-01-15T05:00:00.000Z", [v("total", "5140.00")], { kind: "closing" }),
      reading("m3", "2026-01-15T06:00:00.000Z", [v("total", "0.00")], { kind: "opening" }),
      reading("m3", "2026-01-25T06:00:00.000Z", [v("total", "95.00")]),
    ];
    const intervals = computeIntervals(readings, [oldMeter, newMeter]);
    expect(intervals.map((i) => [i.meterId, i.units])).toEqual([
      ["m1", "140.000000"],
      ["m3", "95.000000"],
    ]);
  });

  it("gives no daily average for very short intervals", () => {
    const readings = [
      reading("m1", "2026-01-01T05:00:00.000Z", [v("total", "1000.00")]),
      reading("m1", "2026-01-01T05:10:00.000Z", [v("total", "1001.00")]),
    ];
    const [interval] = computeIntervals(readings, [standard]);
    expect(interval.units).toBe("1.000000");
    expect(interval.tooShortToAverage).toBe(true);
    expect(interval.dailyAverage).toBeNull();
  });

  it("flags unusually high intervals without blocking them", () => {
    const values = ["1000.00", "1010.00", "1020.00", "1030.00", "1130.00"];
    const readings = values.map((value, i) =>
      reading("m1", new Date(Date.parse("2026-01-01T05:00:00Z") + i * MS_PER_DAY).toISOString(), [v("total", value)]),
    );
    const intervals = computeIntervals(readings, [standard]);
    expect(intervals.map((i) => i.unusual)).toEqual([false, false, false, true]);
  });

  it("spreads usage evenly across Karachi days and conserves the total", () => {
    // 18:00Z on Jan 1 = 23:00 Karachi; 12 hours later = 11:00 Jan 2 Karachi.
    const readings = [
      reading("m1", "2026-01-01T18:00:00.000Z", [v("total", "0.00")]),
      reading("m1", "2026-01-02T06:00:00.000Z", [v("total", "12.00")]),
    ];
    const daily = allocateDaily(computeIntervals(readings, [standard]));
    expect(daily.get("2026-01-01")?.units).toBe(1_000_000n); // 1 hour of 12
    expect(daily.get("2026-01-02")?.units).toBe(11_000_000n);

    const odd = [
      reading("m1", "2026-01-01T05:00:00.000Z", [v("total", "0.00")]),
      reading("m1", "2026-01-04T05:00:00.000Z", [v("total", "10.00")]),
    ];
    const parts = [...allocateDaily(computeIntervals(odd, [standard])).values()].map((d) => d.units);
    expect(parts.reduce((a, b) => a + b, 0n)).toBe(10_000_000n);
  });

  it("shows gaps as missing data (null), not zero usage", () => {
    const readings = [
      reading("m1", "2026-01-01T19:00:00.000Z", [v("total", "0.00")]), // Karachi midnight Jan 2
      reading("m1", "2026-01-03T19:00:00.000Z", [v("total", "20.00")]), // Karachi midnight Jan 4
    ];
    const daily = allocateDaily(computeIntervals(readings, [standard]));
    const days = buildUsageSeries(daily, { from: "2026-01-01", to: "2026-01-05" }, "day");
    expect(days.map((d) => d.units)).toEqual([null, "10.000000", "10.000000", null, null]);
    expect(days[1].coverage).toBe(1);

    const weeks = buildUsageSeries(daily, { from: "2026-01-01", to: "2026-01-11" }, "week");
    expect(weeks.map((w) => w.key)).toEqual(["2025-12-29", "2026-01-05"]);
    expect(weeks[0].units).toBe("20.000000");
    expect(weeks[0].coverage).toBeCloseTo(0.5);
    expect(weeks[1].units).toBeNull();

    const months = buildUsageSeries(daily, { from: "2026-01-01", to: "2026-01-31" }, "month");
    expect(months).toHaveLength(1);
    expect(months[0].units).toBe("20.000000");
  });

  it("finds periods without readings longer than the threshold", () => {
    const readings = [
      reading("m1", "2026-01-01T05:00:00.000Z", [v("total", "0.00")]),
      reading("m1", "2026-01-05T05:00:00.000Z", [v("total", "1.00")]),
      reading("m1", "2026-01-25T05:00:00.000Z", [v("total", "2.00")]),
    ];
    const now = Date.parse("2026-02-10T05:00:00Z");
    expect(findMissingPeriods(readings, now, 10)).toEqual([
      { from: "2026-01-05T05:00:00.000Z", to: "2026-01-25T05:00:00.000Z", days: 20 },
      { from: "2026-01-25T05:00:00.000Z", to: null, days: 16 },
    ]);
    expect(findMissingPeriods(readings, now, 30)).toEqual([]);
  });

  it("computes a trend only when both windows are well covered", () => {
    const readings = [
      reading("m1", "2025-11-01T19:00:00.000Z", [v("total", "0.00")]),
      reading("m1", "2025-12-01T19:00:00.000Z", [v("total", "300.00")]), // 10/day
      reading("m1", "2025-12-31T19:00:00.000Z", [v("total", "750.00")]), // 15/day
    ];
    const daily = allocateDaily(computeIntervals(readings, [standard]));
    const trend = usageTrend(daily, "2025-12-31", 30);
    expect(trend).toEqual({ recentDailyAverage: "15.000000", previousDailyAverage: "10.000000", changePercent: 50 });
    expect(usageTrend(daily, "2026-03-31", 30)).toBeNull();
  });

  it("formats units for display", () => {
    expect(formatUnits("12.345678")).toBe("12.35");
    expect(formatUnits("100.000000")).toBe("100");
    expect(formatUnits("0.004000")).toBe("0");
  });
});
