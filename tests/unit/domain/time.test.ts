import { describe, expect, it } from "vitest";

import {
  addDays,
  addMonths,
  daysBetween,
  firstOfMonth,
  isDateKey,
  isMonthKey,
  startOfDay,
  startOfWeek,
  toDateKey,
  toLocalDateTime,
  toMonthKey,
  zonedLocalToInstant,
} from "@/domain/shared/time";

describe("Asia/Karachi time helpers", () => {
  it("puts day boundaries at Karachi midnight (UTC+5), not UTC midnight", () => {
    // 18:59Z is 23:59 in Karachi; 19:00Z is the next Karachi day.
    expect(toDateKey(Date.parse("2026-03-31T18:59:59Z"))).toBe("2026-03-31");
    expect(toDateKey(Date.parse("2026-03-31T19:00:00Z"))).toBe("2026-04-01");
    expect(startOfDay("2026-04-01")).toBe(Date.parse("2026-03-31T19:00:00Z"));
  });

  it("converts local wall time to an instant and back", () => {
    const ms = zonedLocalToInstant("2026-07-15T08:30");
    expect(ms).toBe(Date.parse("2026-07-15T03:30:00Z"));
    expect(toLocalDateTime(ms!)).toBe("2026-07-15T08:30");
    expect(zonedLocalToInstant("2026-02-30T08:30")).toBeNull();
    expect(zonedLocalToInstant("not a date")).toBeNull();
  });

  it("does calendar arithmetic on date keys", () => {
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(daysBetween("2026-01-01", "2026-03-01")).toBe(59);
    expect(startOfWeek("2026-12-23")).toBe("2026-12-21"); // Wednesday -> Monday
    expect(startOfWeek("2026-12-21")).toBe("2026-12-21");
    expect(toMonthKey("2026-12-23")).toBe("2026-12");
    expect(firstOfMonth("2026-12")).toBe("2026-12-01");
    expect(addMonths("2026-11", 2)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });

  it("validates keys strictly", () => {
    expect(isDateKey("2026-02-29")).toBe(false);
    expect(isDateKey("2024-02-29")).toBe(true);
    expect(isDateKey("2026-1-01")).toBe(false);
    expect(isMonthKey("2026-13")).toBe(false);
    expect(isMonthKey("2026-12")).toBe(true);
  });
});
