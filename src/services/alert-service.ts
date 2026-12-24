import type { Repositories } from "@/data/repositories";
import { applyDismissals, connectionAlerts, groupAlerts, type AlertFacts, type AlertGroup } from "@/domain/alerts/alerts";
import type { ConnectionRecord } from "@/domain/connections/types";
import { addDays, daysBetween, toDateKey, type DateKey } from "@/domain/shared/time";
import { slabLimits } from "@/domain/tariffs/estimate";
import { approvedOnly } from "@/domain/tariffs/types";
import { err, ok, type Result } from "@/types/result";

import { createEstimateService, type CycleRequest } from "./estimate-service";

/**
 * In-app alerts (Phase 4C). Worked out when a page opens, from the user's own data, for every connection; nothing
 * is sent and no background job runs. Only dismissals are stored (alert_dismissals). Every call checks the signed-in
 * user: another user's connection or alert is "not found".
 */
export interface AlertServiceDependencies {
  repos: Pick<Repositories, "connections" | "meters" | "tariffCategories" | "tariffs" | "bills" | "readings" | "providers" | "nextReadings" | "budgets" | "alertDismissals">;
  /** Current time (ms). Injected for tests. */
  now?: () => number;
  /** Defaults to process.env.NODE_ENV === "production". */
  isProduction?: () => boolean;
}

export interface AlertsView {
  groups: AlertGroup[];
  /** Alerts showing now, for the count on the menu. */
  count: number;
  today: DateKey;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** The forecast change is measured against the forecast as it stood this many days ago. */
const WEEK = 7;

/** The same repositories, as they stood at the end of a day: later readings and bills are left out. */
function asOfRepos<R extends Pick<Repositories, "readings" | "bills">>(repos: R, day: DateKey): R {
  return {
    ...repos,
    readings: {
      ...repos.readings,
      listByConnection: async (userId: string, connectionId: string) =>
        (await repos.readings.listByConnection(userId, connectionId)).filter((r) => toDateKey(Date.parse(r.readAt)) <= day),
    },
    bills: {
      ...repos.bills,
      list: async (...args: Parameters<Repositories["bills"]["list"]>) => (await repos.bills.list(...args)).filter((b) => b.readingDate === null || b.readingDate <= day),
    },
  };
}

export function createAlertService({ repos, now = Date.now, isProduction = () => process.env.NODE_ENV === "production" }: AlertServiceDependencies) {
  const estimates = createEstimateService({ repos, now, isProduction });

  async function facts(userId: string, c: ConnectionRecord): Promise<Result<AlertFacts>> {
    const today = toDateKey(now());
    const meters = await repos.meters.listByConnection(userId, c.id);
    const meter = meters.find((m) => m.removedAt === null) ?? null;

    // The newest bill: due date, units and billing days.
    const bills = (await repos.bills.list(userId, { connectionId: c.id })).sort((a, b) => b.billingMonth.localeCompare(a.billingMonth));
    const newest = bills[0] ?? null;
    const before = newest ? bills.find((b) => b.billingMonth < newest.billingMonth && b.readingDate !== null) : undefined;
    const lastBill: AlertFacts["lastBill"] = newest && {
      id: newest.id,
      billingMonth: newest.billingMonth,
      dueDate: newest.dueDate,
      amountPayablePaisa: newest.amountPayablePaisa,
      amountAfterDueDatePaisa: newest.amountAfterDueDatePaisa,
      units: newest.unitsBilled === null ? null : Number(newest.unitsBilled),
      days: newest.readingDate && before?.readingDate && before.readingDate < newest.readingDate ? daysBetween(before.readingDate, newest.readingDate) : null,
    };

    // The current cycle and its forecast (the same service as the forecast page). Synthetic data in production is
    // refused there; then only the bill alerts are worked out.
    const fc = await estimates.forecastCycle(userId, c.id);
    if (!fc.ok && fc.error.code !== "UNAVAILABLE") return fc;
    const view = fc.ok ? fc.value : null;
    const cycleView = view?.cycle ?? null;
    let cycle: AlertFacts["cycle"] = null;
    let forecast: AlertFacts["forecast"] = null;
    let forecastWeekAgo: AlertFacts["forecastWeekAgo"] = null;
    if (cycleView && "start" in cycleView && cycleView.state !== "meter_changed") {
      const saved = await repos.nextReadings.get(userId, c.id);
      const savedDate = saved && saved.cycleStart === cycleView.start.date ? saved.nextReadingDate : null;
      const suggested = cycleView.state === "estimate" ? cycleView.nextReadingDate : cycleView.state === "needs_next_date" ? cycleView.suggestedNextReadingDate : null;
      const unitsSoFar = "usage" in cycleView ? Number(cycleView.usage.totalUnits) : null;
      cycle = {
        start: cycleView.start.date,
        nextReadingDate: savedDate ?? suggested ?? null,
        nextReadingDateSaved: savedDate !== null,
        unitsSoFar: cycleView.state === "reading_conflict" ? null : unitsSoFar,
      };
      if (cycleView.state === "estimate" && view?.forecast?.status === "forecast") {
        const f = view.forecast;
        forecast = {
          low: f.low,
          likely: f.likely,
          high: f.high,
          cycleDays: daysBetween(cycleView.start.date, cycleView.nextReadingDate),
          confidence: { level: f.confidence.level, reason: f.confidence.reason },
        };
        // The forecast as it stood a week ago: the same rules on the readings and bills up to that day.
        const asOf = addDays(today, -WEEK);
        if (asOf > cycleView.start.date) {
          const past = createEstimateService({ repos: asOfRepos(repos, asOf), now: () => Date.parse(`${asOf}T23:59:59+05:00`), isProduction });
          const request: CycleRequest = { nextReadingDate: cycleView.nextReadingDate };
          const then = await past.forecastCycle(userId, c.id, request);
          if (then.ok && then.value.cycle.state === "estimate" && then.value.cycle.start.date === cycleView.start.date && then.value.forecast?.status === "forecast") {
            forecastWeekAgo = { likely: then.value.forecast.likely, asOf };
          }
        }
      }
    }

    // Slab limits of the approved tariff (standard meters with a confirmed status).
    let slabs: AlertFacts["slabs"] = null;
    if (meter?.meteringMode === "standard" && c.residentialStatus && cycle) {
      const data = await repos.tariffs.loadForProvider(c.providerId);
      if (!(data.synthetic && isProduction())) {
        const day = cycle.nextReadingDate ? addDays(cycle.nextReadingDate, -1) : today;
        slabs = slabLimits(approvedOnly(data), { providerId: c.providerId, categoryId: c.tariffCategoryId, rateClass: c.residentialStatus, day });
      }
    }

    const budget = await repos.budgets.getActive(userId, c.id);
    return ok({
      connectionId: c.id,
      today,
      meteringMode: meter?.meteringMode ?? null,
      status: c.residentialStatus,
      cycle,
      forecast,
      forecastWeekAgo,
      slabs,
      lastBill,
      budget: budget && { id: budget.id, units: Number(budget.units) },
    });
  }

  async function groupFor(userId: string, c: ConnectionRecord, dismissals: Awaited<ReturnType<typeof repos.alertDismissals.listByUser>>) {
    const f = await facts(userId, c);
    if (!f.ok) return f;
    const visible = applyDismissals(connectionAlerts(f.value), dismissals);
    return ok({ facts: f.value, visible, group: groupAlerts({ id: c.id, nickname: c.nickname }, f.value, visible) });
  }

  return {
    /** Alerts showing now for every connection of the user, grouped by connection. */
    async list(userId: string): Promise<Result<AlertsView>> {
      if (!userId) return err("UNAUTHENTICATED", "Sign in to see alerts.");
      const connections = await repos.connections.listByUser(userId);
      const dismissals = await repos.alertDismissals.listByUser(userId);
      const groups: AlertGroup[] = [];
      for (const c of connections) {
        const g = await groupFor(userId, c, dismissals);
        if (!g.ok) return g;
        if (g.value.group) groups.push(g.value.group);
      }
      return ok({ groups, count: groups.reduce((n, g) => n + g.alerts.length, 0), today: toDateKey(now()) });
    },

    /** Dismisses an alert that is showing now on one of the user's connections. */
    async dismiss(userId: string, connectionId: string, alertKey: string): Promise<Result<true>> {
      if (!userId) return err("UNAUTHENTICATED", "Sign in to dismiss alerts.");
      if (!UUID.test(connectionId)) return err("NOT_FOUND", "Alert not found.");
      const connection = await repos.connections.getById(userId, connectionId);
      if (!connection.ok) return err("NOT_FOUND", "Alert not found.");
      const dismissals = await repos.alertDismissals.listByUser(userId);
      const g = await groupFor(userId, connection.value, dismissals);
      if (!g.ok) return g;
      const alert = g.value.visible.find((a) => a.key === alertKey);
      if (!alert) return err("NOT_FOUND", "This alert is no longer showing.");
      const saved = await repos.alertDismissals.dismiss(userId, connectionId, alert.key, alert.severity);
      return saved.ok ? ok(true) : saved;
    },
  };
}

export type AlertService = ReturnType<typeof createAlertService>;
