import { err, type Result } from "@/types/result";

import { MockDatabaseError, type MockDatabase, type MockDatabaseState } from "./mock-database";

export const SAVE_FAILED = "Your change could not be saved. Nothing was changed; please try again.";

export interface MockContext {
  db: MockDatabase;
  now(): string;
  newId(): string;
  /**
   * Runs a write in one transaction. If `fn` returns an error result, or a
   * save fails, nothing is kept (the draft is discarded) — like a database
   * transaction that rolls back.
   */
  write<T>(fn: (draft: MockDatabaseState) => Result<T>): Promise<Result<T>>;
}

class Rollback {
  constructor(readonly result: Result<never>) {}
}

export function createMockContext(deps: {
  db: MockDatabase;
  now: () => string;
  newId: () => string;
  logger: Pick<Console, "error">;
}): MockContext {
  return {
    db: deps.db,
    now: deps.now,
    newId: deps.newId,
    async write(fn) {
      try {
        return await deps.db.transaction((draft) => {
          const result = fn(draft);
          if (!result.ok) throw new Rollback(result);
          return result;
        });
      } catch (error) {
        if (error instanceof Rollback) return error.result;
        if (!(error instanceof MockDatabaseError)) throw error;
        deps.logger.error(`[bijliwise] ${error.message}`);
        return err("UNAVAILABLE", SAVE_FAILED);
      }
    },
  };
}

/** Removes everything that belongs to a connection (mirrors ON DELETE CASCADE). Returns the removed documents. */
export function cascadeConnection(s: MockDatabaseState, connectionId: string) {
  const documents = s.documents.filter((d) => d.connectionId === connectionId);
  const billIds = new Set(s.bills.filter((b) => b.connectionId === connectionId).map((b) => b.id));
  s.meters = s.meters.filter((m) => m.connectionId !== connectionId);
  s.readings = s.readings.filter((r) => r.connectionId !== connectionId);
  s.meterSettingCorrections = s.meterSettingCorrections.filter((c) => c.connectionId !== connectionId);
  s.bills = s.bills.filter((b) => b.connectionId !== connectionId);
  s.ocrExtractions = s.ocrExtractions.filter((o) => !billIds.has(o.billId));
  s.documents = s.documents.filter((d) => d.connectionId !== connectionId);
  s.unitBudgets = s.unitBudgets.filter((b) => b.connectionId !== connectionId);
  s.nextReadingDates = s.nextReadingDates.filter((r) => r.connectionId !== connectionId);
  s.alertDismissals = s.alertDismissals.filter((d) => d.connectionId !== connectionId);
  return documents;
}
