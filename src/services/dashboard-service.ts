import type { Repositories } from "@/data/repositories";

import type { ConnectionService, ConnectionSummary, ConnectionView } from "./connection-service";
import { getDashboardIllustration, type DashboardIllustration } from "./illustrative/dashboard-illustration";

export type ActivityKind = "connection_added" | "connection_updated";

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
  /** Always labelled as illustrative in the UI. */
  illustration: DashboardIllustration;
}

export function createDashboardService(deps: {
  repos: Pick<Repositories, "profiles">;
  connections: ConnectionService;
}) {
  return {
    async getDashboard(userId: string): Promise<DashboardData> {
      const [profile, connections] = await Promise.all([
        deps.repos.profiles.getByUserId(userId),
        deps.connections.list(userId),
      ]);
      const active = connections.filter((c) => c.status === "active");

      const recentActivity = connections
        .flatMap<ActivityItem>((c) => {
          const items: ActivityItem[] = [
            { id: `${c.id}:added`, kind: "connection_added", title: `Added connection "${c.nickname}"`, occurredAt: c.createdAt, href: `/connections/${c.id}` },
          ];
          if (c.updatedAt !== c.createdAt) {
            items.push({ id: `${c.id}:updated`, kind: "connection_updated", title: `Updated connection "${c.nickname}"`, occurredAt: c.updatedAt, href: `/connections/${c.id}` });
          }
          return items;
        })
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
        .slice(0, 6);

      return {
        displayName: profile.ok ? profile.value.fullName : "there",
        connections: { total: connections.length, active: active.length, inactive: connections.length - active.length },
        primaryConnection: active[0] ?? null,
        recentActivity,
        illustration: getDashboardIllustration(),
      };
    },
  };
}

export type DashboardService = ReturnType<typeof createDashboardService>;
