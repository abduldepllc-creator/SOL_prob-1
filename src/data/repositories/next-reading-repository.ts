import type { MeterRegisterKind } from "@/domain/connections/types";
import type { DateKey } from "@/domain/shared/time";
import type { Result } from "@/types/result";

/**
 * The next reading date a user confirmed for the current billing cycle of one
 * of their connections (migration 0018, table next_reading_dates). One row per
 * connection. It belongs to the cycle that started on cycleStart: a bill whose
 * reading date is after cycleStart starts a new cycle and removes the row
 * (a database trigger; the mock bill repository does the same).
 */
export interface NextReadingDateRecord {
  connectionId: string;
  userId: string;
  cycleStart: DateKey;
  nextReadingDate: DateKey;
  /**
   * The start reading the user typed when the cycle has no bill to start from
   * (migration 0020): a total, or peak and off-peak. Null when the cycle starts
   * from a bill.
   */
  startValues: SavedStartValue[] | null;
  createdAt: string;
  updatedAt: string;
}

export interface SavedStartValue {
  register: Extract<MeterRegisterKind, "total" | "peak" | "off_peak">;
  /** 2 decimals, e.g. "1234.50". */
  value: string;
}

/** Every call is scoped by the acting user's id: another user's connection is "not found". */
export interface NextReadingDateRepository {
  get(userId: string, connectionId: string): Promise<NextReadingDateRecord | null>;
  /** Saves (or replaces) the connection's date. nextReadingDate must be after cycleStart and within 62 days of it. */
  save(
    userId: string,
    connectionId: string,
    cycleStart: DateKey,
    nextReadingDate: DateKey,
    startValues?: SavedStartValue[] | null,
  ): Promise<Result<NextReadingDateRecord>>;
  /** Removes the saved date (NOT_FOUND when there is none). */
  clear(userId: string, connectionId: string): Promise<Result<true>>;
}
