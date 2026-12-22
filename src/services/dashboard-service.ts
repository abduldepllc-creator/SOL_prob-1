import type { Repositories } from "@/data/repositories";

import type { ConnectionService, ConnectionSummary, ConnectionView } from "./connection-service";
import type { DashboardUsage, UsageService } from "./usage-service";

export type ActivityKind = "connection_added" | "connection_updated" | "reading_added" | "bill_added";

/** Real activity derived from the user's own records (not demo content). */
export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  title: string;
  occurredAt: string;
  href: string;
}

export interface DashboardData {
  displayName: string;
  connections: ConnectionSummary;
  primaryConnection: ConnectionView | null;
  recentActivity: ActivityItem[];
  /** Calculated from the user's own confirmed readings, per active connection. Estimates between readings. */
  usage: DashboardUsage[];
  progress: { hasReadings: boolean; hasBills: boolean };
}

export function createDashboardService(deps: {
  repos: Pick<Repositories, "profiles" | "readings" | "bills">;
  connections: ConnectionService;
  usage: UsageService;
}) {
  return {
    async getDashboard(userId: string): Promise<DashboardData> {
      const [profile, connections, readings, bills, usage] = await Promise.all([
        deps.repos.profiles.getByUserId(userId),
        deps.connections.list(userId),
        deps.repos.readings.listByUser(userId),
        deps.repos.bills.list(userId),
        deps.usage.dashboard(userId),
      ]);
      const active = connections.filter((c) => c.status === "active");
      const nickname = new Map(connections.map((c) => [c.id, c.nickname]));

      const recentActivity = [
        ...connections.flatMap<ActivityItem>((c) => {
          const items: ActivityItem[] = [
            { id: `${c.id}:added`, kind: "connection_added", title: `Added connection "${c.nickname}"`, occurredAt: c.createdAt, href: `/connections/${c.id}` },
          ];
          if (c.updatedAt !== c.createdAt) {
            items.push({ id: `${c.id}:updated`, kind: "connection_updated", title: `Updated connection "${c.nickname}"`, occurredAt: c.updatedAt, href: `/connections/${c.id}` });
          }
          return items;
        }),
        ...readings.map<ActivityItem>((r) => ({
          id: `${r.id}:reading`,
          kind: "reading_added",
          title: `${r.source === "correction" ? "Corrected a reading" : "Recorded a reading"} for "${nickname.get(r.connectionId) ?? "a connection"}"`,
          occurredAt: r.createdAt,
          href: `/readings?connection=${r.connectionId}`,
        })),
        ...bills.map<ActivityItem>((b) => ({
          id: `${b.id}:bill`,
          kind: "bill_added",
          title: `Added the ${b.billingMonth} bill for "${nickname.get(b.connectionId) ?? "a connection"}"`,
          occurredAt: b.createdAt,
          href: `/bills/${b.id}`,
        })),
      ]
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
        .slice(0, 6);

      return {
        displayName: profile.ok ? profile.value.fullName : "there",
        connections: { total: connections.length, active: active.length, inactive: connections.length - active.length },
        primaryConnection: active[0] ?? null,
        recentActivity,
        usage,
        progress: { hasReadings: readings.length > 0, hasBills: bills.length > 0 },
      };
    },
  };
}

export type DashboardService = ReturnType<typeof createDashboardService>;
