import type { NextReadingDateRecord, NextReadingDateRepository, SavedStartValue } from "@/data/repositories/next-reading-repository";
import { addDays } from "@/domain/shared/time";
import { err, ok } from "@/types/result";

import type { MockContext } from "./mock-context";
import type { MockDatabaseState } from "./mock-database";

/** Longest cycle the table accepts (check next_reading_dates_range in migration 0018). */
const MAX_DAYS = 62;

/** Mirrors check next_reading_dates_start_values (migration 0020): a total, or peak and off-peak, all ≥ 0. */
function validStart(values: SavedStartValue[] | null): boolean {
  if (values === null) return true;
  if (values.some((v) => !/^\d{1,10}(\.\d{1,2})?$/.test(v.value))) return false;
  const kinds = values.map((v) => v.register).sort().join(",");
  return kinds === "total" || kinds === "off_peak,peak";
}

/**
 * Mirrors trigger bills_clear_next_reading_date (migration 0018): a bill whose
 * reading date is after the saved cycle start begins a new cycle, so the saved
 * next reading date no longer applies.
 */
export function clearNextReadingDateForBill(s: MockDatabaseState, connectionId: string, readingDate: string | null) {
  if (readingDate === null) return;
  s.nextReadingDates = s.nextReadingDates.filter((r) => !(r.connectionId === connectionId && r.cycleStart < readingDate));
}

/** Mock saved next reading dates (mirrors migration 0018: owner only, one row per connection). */
export function createMockNextReadingRepository(ctx: MockContext): NextReadingDateRepository {
  return {
    async get(userId, connectionId) {
      return ctx.db.read((s) => {
        const row = s.nextReadingDates.find((r) => r.connectionId === connectionId && r.userId === userId);
        return row ? { ...row, startValues: row.startValues ?? null } : null;
      });
    },
    async save(userId, connectionId, cycleStart, nextReadingDate, startValues = null) {
      if (!validStart(startValues)) return err("VALIDATION", "The start reading is not valid.");
      if (!(nextReadingDate > cycleStart && nextReadingDate <= addDays(cycleStart, MAX_DAYS))) {
        return err("VALIDATION", `The next reading date must be after the cycle start and within ${MAX_DAYS} days of it.`, {
          nextReadingDate: [`Choose a date within ${MAX_DAYS} days of the cycle start.`],
        });
      }
      return ctx.write((s) => {
        if (!s.connections.some((c) => c.id === connectionId && c.userId === userId)) return err("NOT_FOUND", "Connection not found.");
        const now = ctx.now();
        const existing = s.nextReadingDates.find((r) => r.connectionId === connectionId);
        if (existing) {
          existing.cycleStart = cycleStart;
          existing.nextReadingDate = nextReadingDate;
          existing.startValues = startValues && structuredClone(startValues);
          existing.updatedAt = now;
          return ok({ ...existing });
        }
        const record: NextReadingDateRecord = { connectionId, userId, cycleStart, nextReadingDate, startValues: startValues && structuredClone(startValues), createdAt: now, updatedAt: now };
        s.nextReadingDates.push(record);
        return ok({ ...record });
      });
    },
    async clear(userId, connectionId) {
      return ctx.write((s) => {
        const before = s.nextReadingDates.length;
        s.nextReadingDates = s.nextReadingDates.filter((r) => !(r.connectionId === connectionId && r.userId === userId));
        return s.nextReadingDates.length < before ? ok(true as const) : err("NOT_FOUND", "No saved next reading date.");
      });
    },
  };
}
