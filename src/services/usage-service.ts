import type { Repositories } from "@/data/repositories";
import { UNITS_SCALE, type MeterSettingCorrectionRecord, type ReadingValue } from "@/domain/readings/types";
import {
  allocateDaily,
  buildUsageSeries,
  computeIntervals,
  currentReadings,
  DEFAULT_MISSING_READING_THRESHOLD_DAYS,
  divRound,
  scaledToDecimal,
  findMissingPeriods,
  usageTrend,
  type Granularity,
  type MissingPeriod,
  type UsageBucket,
  type UsageInterval,
  type UsageTrend,
} from "@/domain/readings/usage";
import { addDays, addMonths, firstOfMonth, MS_PER_DAY, startOfWeek, toDateKey, toMonthKey, type DateKey } from "@/domain/shared/time";
import { err, ok, type Result } from "@/types/result";

import { meterLabel } from "./reading-service";

export type TimelineEvent =
  | {
      type: "reading";
      id: string;
      at: string;
      meterLabel: string;
      kind: "regular" | "opening" | "closing";
      source: "manual_entry" | "meter_replacement" | "correction";
      status: "confirmed" | "unconfirmed";
      values: ReadingValue[];
      superseded: boolean;
      correctionReason: string | null;
      units: string | null;
      unusual: boolean;
    }
  | { type: "bill"; id: string; at: string; billingMonth: string; amountPayablePaisa: number; unitsBilled: string | null }
  | { type: "meter_installed" | "meter_removed"; id: string; at: string; meterLabel: string }
  | {
      type: "setting_corrected";
      id: string;
      at: string;
      setting: MeterSettingCorrectionRecord["setting"];
      oldValue: string;
      newValue: string;
      reason: string;
    }
  | { type: "missing"; id: string; at: string; from: string; to: string | null; days: number };

export interface UsageSeries {
  granularity: Granularity;
  buckets: UsageBucket[];
}

export interface ConnectionUsage {
  connection: { id: string; nickname: string };
  thresholdDays: number;
  /** At least one interval with known units exists. */
  hasUsage: boolean;
  series: Record<Granularity, UsageSeries>;
  trend: UsageTrend | null;
  unusual: Pick<UsageInterval, "id" | "from" | "to" | "units" | "dailyAverage">[];
  missing: MissingPeriod[];
  latest: { readAt: string; dailyAverage: string | null } | null;
  events: TimelineEvent[];
}

export interface DashboardUsage {
  connectionId: string;
  nickname: string;
  hasUsage: boolean;
  /** Last 12 weeks, for the dashboard chart. */
  weekly: UsageBucket[];
  /** Units in the last 30 days (covered part) and average per covered day. */
  last30: { units: string | null; coverage: number; dailyAverage: string | null };
  trend: UsageTrend | null;
  lastReadingAt: string | null;
  /** Ongoing gap since the last reading longer than the threshold. */
  overdueDays: number | null;
  unusualCount: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function windowStart(granularity: Granularity, today: DateKey): DateKey {
  if (granularity === "day") return addDays(today, -29);
  if (granularity === "week") return addDays(startOfWeek(today), -7 * 11);
  return firstOfMonth(addMonths(toMonthKey(today), -11));
}

export function createUsageService(deps: {
  repos: Pick<Repositories, "connections" | "meters" | "readings" | "bills">;
  missingReadingThresholdDays?: number;
  now?: () => Date;
}) {
  const { repos } = deps;
  const threshold = deps.missingReadingThresholdDays ?? DEFAULT_MISSING_READING_THRESHOLD_DAYS;
  const now = deps.now ?? (() => new Date());

  async function compute(userId: string, connectionId: string) {
    const [meters, readings] = await Promise.all([
      repos.meters.listByConnection(userId, connectionId),
      repos.readings.listByConnection(userId, connectionId),
    ]);
    const intervals = computeIntervals(readings, meters);
    const daily = allocateDaily(intervals);
    const today = toDateKey(now().getTime());
    const firstDay = readings.length ? toDateKey(Math.min(...readings.map((r) => Date.parse(r.readAt)))) : today;
    const series = (granularity: Granularity): UsageSeries => {
      const start = windowStart(granularity, today);
      // Do not show empty buckets from before the first reading.
      const from = firstDay > start ? (granularity === "day" ? firstDay : granularity === "week" ? startOfWeek(firstDay) : firstOfMonth(toMonthKey(firstDay))) : start;
      return { granularity, buckets: buildUsageSeries(daily, { from, to: today }, granularity) };
    };
    return { meters, readings, intervals, daily, today, series };
  }

  return {
    async connectionUsage(userId: string, connectionId: string): Promise<Result<ConnectionUsage>> {
      if (!UUID.test(connectionId)) return err("NOT_FOUND", "Connection not found.");
      const connection = await repos.connections.getById(userId, connectionId);
      if (!connection.ok) return connection;
      const [{ meters, readings, intervals, daily, today, series }, bills, corrections] = await Promise.all([
        compute(userId, connectionId),
        repos.bills.list(userId, { connectionId }),
        repos.readings.listSettingCorrections(userId, connectionId),
      ]);
      const missing = findMissingPeriods(readings, now().getTime(), threshold);
      const meterById = new Map(meters.map((m) => [m.id, m]));
      const intervalTo = new Map(intervals.map((i) => [i.toReadingId, i]));
      const current = new Set(currentReadings(readings).map((r) => r.id));

      const events: TimelineEvent[] = [
        ...readings.map((r): TimelineEvent => ({
          type: "reading",
          id: r.id,
          at: r.readAt,
          meterLabel: meterById.get(r.meterId) ? meterLabel(meterById.get(r.meterId)!) : "Meter",
          kind: r.kind,
          source: r.source,
          status: r.status,
          values: r.values,
          superseded: !current.has(r.id),
          correctionReason: r.correctionReason,
          units: intervalTo.get(r.id)?.units ?? null,
          unusual: intervalTo.get(r.id)?.unusual ?? false,
        })),
        ...bills.map((b): TimelineEvent => ({
          type: "bill",
          id: b.id,
          at: `${b.readingDate ?? b.issueDate ?? firstOfMonth(b.billingMonth)}T12:00:00.000+05:00`,
          billingMonth: b.billingMonth,
          amountPayablePaisa: b.amountPayablePaisa,
          unitsBilled: b.unitsBilled,
        })),
        ...meters.flatMap((m): TimelineEvent[] => [
          ...(m.installedAt ? [{ type: "meter_installed" as const, id: `${m.id}:installed`, at: `${m.installedAt}T12:00:00.000+05:00`, meterLabel: meterLabel(m) }] : []),
          ...(m.removedAt ? [{ type: "meter_removed" as const, id: `${m.id}:removed`, at: `${m.removedAt}T12:00:00.000+05:00`, meterLabel: meterLabel(m) }] : []),
        ]),
        ...corrections.map((c): TimelineEvent => ({
          type: "setting_corrected",
          id: c.id,
          at: c.createdAt,
          setting: c.setting,
          oldValue: c.oldValue,
          newValue: c.newValue,
          reason: c.reason,
        })),
        ...missing.map((p): TimelineEvent => ({ type: "missing", id: `missing:${p.from}`, at: p.to ?? now().toISOString(), ...p })),
      ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

      const latestInterval = intervals.at(-1);
      const effective = readings.filter((r) => r.status === "confirmed" && current.has(r.id));
      return ok({
        connection: { id: connection.value.id, nickname: connection.value.nickname },
        thresholdDays: threshold,
        hasUsage: intervals.some((i) => i.units !== null),
        series: { day: series("day"), week: series("week"), month: series("month") },
        trend: usageTrend(daily, today),
        unusual: intervals.filter((i) => i.unusual).map(({ id, from, to, units, dailyAverage }) => ({ id, from, to, units, dailyAverage })),
        missing,
        latest: effective.length
          ? { readAt: effective.reduce((a, b) => (a.readAt > b.readAt ? a : b)).readAt, dailyAverage: latestInterval?.dailyAverage ?? null }
          : null,
        events,
      });
    },

    async dashboard(userId: string): Promise<DashboardUsage[]> {
      const connections = (await repos.connections.listByUser(userId)).filter((c) => c.status === "active");
      return Promise.all(
        connections.map(async (c): Promise<DashboardUsage> => {
          const { readings, intervals, daily, today, series } = await compute(userId, c.id);
          // Exact totals over the last 30 Karachi days (covered time only).
          let units = 0n;
          let coveredMs = 0;
          for (let day = addDays(today, -29); day <= today; day = addDays(day, 1)) {
            const usage = daily.get(day);
            if (usage) {
              units += usage.units;
              coveredMs += usage.coveredMs;
            }
          }
          const effective = currentReadings(readings).filter((r) => r.status === "confirmed");
          const last = effective.length ? effective.reduce((a, b) => (a.readAt > b.readAt ? a : b)).readAt : null;
          const overdue = findMissingPeriods(readings, now().getTime(), threshold).find((p) => p.to === null);
          return {
            connectionId: c.id,
            nickname: c.nickname,
            hasUsage: intervals.some((i) => i.units !== null),
            weekly: series("week").buckets,
            last30: {
              units: coveredMs > 0 ? scaledToDecimal(units, UNITS_SCALE) : null,
              coverage: Math.min(1, coveredMs / (30 * MS_PER_DAY)),
              dailyAverage: coveredMs > 0 ? scaledToDecimal(divRound(units * BigInt(MS_PER_DAY), BigInt(coveredMs)), UNITS_SCALE) : null,
            },
            trend: usageTrend(daily, today),
            lastReadingAt: last,
            overdueDays: overdue ? overdue.days : null,
            unusualCount: intervals.filter((i) => i.unusual && Date.parse(i.to) > now().getTime() - 90 * 86_400_000).length,
          };
        }),
      );
    },
  };
}

export type UsageService = ReturnType<typeof createUsageService>;
