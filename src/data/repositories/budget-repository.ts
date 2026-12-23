import type { UnitBudgetRecord } from "@/domain/budget/types";
import type { Result } from "@/types/result";

/**
 * Unit budgets belong to one user. Every call is scoped by the acting user's
 * id: another user's connection or budget is "not found". At most one active
 * budget per connection; ending a budget keeps it as history.
 */
export interface BudgetRepository {
  /** The active budget of one of the user's connections, or null. */
  getActive(userId: string, connectionId: string): Promise<UnitBudgetRecord | null>;
  /** Sets the units of the active budget, creating it when none is active. */
  setActive(userId: string, connectionId: string, units: string): Promise<Result<UnitBudgetRecord>>;
  /** Ends the active budget (no-op result NOT_FOUND when none is active). */
  endActive(userId: string, connectionId: string): Promise<Result<UnitBudgetRecord>>;
}
