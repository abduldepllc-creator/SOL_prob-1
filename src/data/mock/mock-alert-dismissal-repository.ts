import type { AlertDismissalRepository } from "@/data/repositories/alert-dismissal-repository";
import { ALERT_KEY, MAX_DISMISS_COUNT, type AlertDismissalRecord } from "@/domain/alerts/types";
import { err, ok } from "@/types/result";

import type { MockContext } from "./mock-context";

/** Mock alert dismissals (mirrors migration 0022: owner only, one row per connection and key, at most two dismissals). */
export function createMockAlertDismissalRepository(ctx: MockContext): AlertDismissalRepository {
  return {
    async listByUser(userId) {
      return ctx.db.read((s) => s.alertDismissals.filter((d) => d.userId === userId));
    },
    async dismiss(userId, connectionId, alertKey, severity) {
      if (!ALERT_KEY.test(alertKey) || !Number.isInteger(severity) || severity < 1 || severity > 9) {
        return err("VALIDATION", "This alert cannot be dismissed.");
      }
      return ctx.write((s) => {
        if (!s.connections.some((c) => c.id === connectionId && c.userId === userId)) return err("NOT_FOUND", "Connection not found.");
        const now = ctx.now();
        const existing = s.alertDismissals.find((d) => d.connectionId === connectionId && d.alertKey === alertKey);
        if (existing) {
          if (existing.dismissCount >= MAX_DISMISS_COUNT) return err("VALIDATION", "This alert was already dismissed.");
          existing.severity = severity;
          existing.dismissCount += 1;
          existing.dismissedAt = now;
          existing.updatedAt = now;
          return ok({ ...existing });
        }
        const record: AlertDismissalRecord = { userId, connectionId, alertKey, severity, dismissCount: 1, dismissedAt: now, createdAt: now, updatedAt: now };
        s.alertDismissals.push(record);
        return ok({ ...record });
      });
    },
  };
}
