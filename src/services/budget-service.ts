import type { Repositories } from "@/data/repositories";
import { budgetStatus, type BudgetStatus } from "@/domain/budget/budget";
import { MAX_BUDGET_UNITS, type UnitBudgetRecord } from "@/domain/budget/types";
import { daysBetween } from "@/domain/shared/time";
import { err, ok, type Result } from "@/types/result";

import type { CycleRequest, EstimateService, ForecastView } from "./estimate-service";

/**
 * Unit budgets (Phase 3). One active budget per connection, in units per
 * billing cycle. Rupee budgets stay off. Every call checks the signed-in user;
 * another user's connection or budget is "not found".
 */
export interface BudgetServiceDependencies {
  repos: Pick<Repositories, "budgets" | "connections">;
  estimates: Pick<EstimateService, "forecastCycle">;
}

export interface BudgetView {
  budget: UnitBudgetRecord | null;
  forecast: ForecastView;
  /** Null without a budget, or before the cycle has usage and a confirmed next reading date. */
  status: BudgetStatus | null;
}

const UNITS = /^\d{1,6}(\.\d{1,2})?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createBudgetService({ repos, estimates }: BudgetServiceDependencies) {
  async function owned(userId: string, connectionId: string): Promise<Result<null>> {
    if (!UUID.test(connectionId)) return err("NOT_FOUND", "Connection not found.");
    const connection = await repos.connections.getById(userId, connectionId);
    return connection.ok ? ok(null) : connection;
  }

  return {
    async view(userId: string, connectionId: string, request: CycleRequest = {}): Promise<Result<BudgetView>> {
      const mine = await owned(userId, connectionId);
      if (!mine.ok) return mine;
      const forecast = await estimates.forecastCycle(userId, connectionId, request);
      if (!forecast.ok) return forecast;
      const budget = await repos.budgets.getActive(userId, connectionId);
      const cycle = forecast.value.cycle;
      if (!budget || cycle.state !== "estimate") return ok({ budget, forecast: forecast.value, status: null });
      const f = forecast.value.forecast;
      const units = f?.status === "forecast" ? { low: f.low, likely: f.likely, high: f.high } : null;
      const status = budgetStatus({
        budgetUnits: Number(budget.units),
        unitsSoFar: Number(cycle.usage.totalUnits),
        daysMeasured: cycle.usage.days,
        daysLeft: f?.status === "forecast" ? f.daysLeft : Math.max(0, daysBetween(cycle.usage.latest.date, cycle.nextReadingDate)),
        forecast: units,
      });
      return ok({ budget, forecast: forecast.value, status });
    },

    /** The active budget of one of the user's connections, or null. */
    async active(userId: string, connectionId: string): Promise<Result<UnitBudgetRecord | null>> {
      const mine = await owned(userId, connectionId);
      if (!mine.ok) return mine;
      return ok(await repos.budgets.getActive(userId, connectionId));
    },

    /** Sets (or changes) the active unit budget of one of the user's connections. */
    async set(userId: string, connectionId: string, rawUnits: string): Promise<Result<UnitBudgetRecord>> {
      const mine = await owned(userId, connectionId);
      if (!mine.ok) return mine;
      const value = rawUnits.trim().replace(/,/g, "");
      if (!UNITS.test(value) || Number(value) <= 0 || Number(value) > MAX_BUDGET_UNITS) {
        return err("VALIDATION", "Enter the budget in units, more than 0 and up to 100,000.", {
          units: [`Enter a number of units above 0 and up to ${MAX_BUDGET_UNITS.toLocaleString("en-PK")}, up to 2 decimals.`],
        });
      }
      return repos.budgets.setActive(userId, connectionId, Number(value).toFixed(2));
    },

    /** Ends the active budget; it is kept as history. */
    async end(userId: string, connectionId: string): Promise<Result<UnitBudgetRecord>> {
      const mine = await owned(userId, connectionId);
      if (!mine.ok) return mine;
      return repos.budgets.endActive(userId, connectionId);
    },
  };
}

export type BudgetService = ReturnType<typeof createBudgetService>;
