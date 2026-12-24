/** Persistence shape — mirrors public.unit_budgets (migration 0017). Units only; no rupee amounts. */
export interface UnitBudgetRecord {
  id: string;
  userId: string;
  connectionId: string;
  /** Units (kWh) per billing cycle, decimal string with 2 decimals. */
  units: string;
  status: "active" | "ended";
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Largest budget accepted (mirrors the unit_budgets_units_range check). */
export const MAX_BUDGET_UNITS = 100_000;
