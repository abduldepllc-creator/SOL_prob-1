import type { BudgetRepository } from "@/data/repositories/budget-repository";
import type { UnitBudgetRecord } from "@/domain/budget/types";
import { err, ok } from "@/types/result";

import type { MockContext } from "./mock-context";

const NOT_FOUND = "Connection not found.";

/** Mock unit budgets (mirrors migration 0017: owner only, one active per connection, ended rows frozen). */
export function createMockBudgetRepository(ctx: MockContext): BudgetRepository {
  return {
    async getActive(userId, connectionId) {
      return ctx.db.read((s) => s.unitBudgets.find((b) => b.userId === userId && b.connectionId === connectionId && b.status === "active") ?? null);
    },
    async setActive(userId, connectionId, units) {
      return ctx.write((s) => {
        if (!s.connections.some((c) => c.id === connectionId && c.userId === userId)) return err("NOT_FOUND", NOT_FOUND);
        const now = ctx.now();
        const active = s.unitBudgets.find((b) => b.userId === userId && b.connectionId === connectionId && b.status === "active");
        if (active) {
          active.units = units;
          active.updatedAt = now;
          return ok({ ...active });
        }
        const record: UnitBudgetRecord = { id: ctx.newId(), userId, connectionId, units, status: "active", endedAt: null, createdAt: now, updatedAt: now };
        s.unitBudgets.push(record);
        return ok({ ...record });
      });
    },
    async endActive(userId, connectionId) {
      return ctx.write((s) => {
        const active = s.unitBudgets.find((b) => b.userId === userId && b.connectionId === connectionId && b.status === "active");
        if (!active) return err("NOT_FOUND", "No active budget for this connection.");
        const now = ctx.now();
        active.status = "ended";
        active.endedAt = now;
        active.updatedAt = now;
        return ok({ ...active });
      });
    },
  };
}
