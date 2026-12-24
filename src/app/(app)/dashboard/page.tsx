import { AlertTriangle, BellRing, Gauge, PlugZap, Plus, ReceiptText, TrendingDown, TrendingUp, WalletCards, Zap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { UsageChart } from "@/components/charts/usage-chart";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { SetupChecklist } from "@/components/dashboard/setup-checklist";
import { StatCard } from "@/components/dashboard/stat-card";
import { CardGridSkeleton, EmptyState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate, formatInteger } from "@/lib/utils/format";
import { formatRupees } from "@/lib/utils/money";
import { toChartBuckets, unitsText } from "@/lib/utils/usage-format";
import { getAlertCount } from "@/modules/alerts/server";
import { requireUser } from "@/modules/auth/server";
import { SyntheticBadge } from "@/modules/estimates/synthetic-banner";
import { getServices } from "@/services";
import type { CycleView, ForecastView } from "@/services/estimate-service";

export const metadata: Metadata = { title: "Dashboard" };

function greeting() {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Karachi" }).format(new Date()),
  );
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

function EstimatedBadge() {
  return (
    <Badge variant="info" title="Usage between two readings is spread evenly over the days in between.">
      Estimated
    </Badge>
  );
}

const CYCLE_STATUS: Record<CycleView["state"], string> = {
  no_meter: "No active meter on this connection.",
  needs_start: "To see your forecast here, open Forecast and enter your last meter reading and the date the meter reader comes next.",
  meter_changed: "The meter was replaced this cycle: no estimate.",
  needs_reading: "Record a reading to see usage so far.",
  reading_conflict: "Your latest reading and your bill do not agree.",
  needs_next_date: "When will the meter reader come next? Add that date on the Forecast page to see your forecast here.",
  estimate: "Estimated charges before taxes are ready.",
};

/** The likely forecast's charges before taxes, when one approved tariff covers the whole cycle. */
function likelyCharges(view: ForecastView | null): string | null {
  const outcome = view?.charges?.find((c) => c.scenario === "likely")?.outcome;
  if (outcome?.status !== "estimated" || outcome.coverage !== null || outcome.estimates.length !== 1) return null;
  const e = outcome.estimates[0];
  return `${e.atLeast ? "at least " : ""}${formatRupees(e.chargesBeforeTaxesPaisa)}`;
}

function EstimateCard({ view, budgetUnits }: { view: ForecastView | null; budgetUnits: string | null }) {
  const cycle = view?.cycle ?? null;
  const usage = cycle && "usage" in cycle ? cycle.usage : null;
  const forecast = cycle?.state === "estimate" && view?.forecast?.status === "forecast" ? view.forecast : null;
  const charges = forecast ? likelyCharges(view) : null;
  return (
    <StatCard
      icon={WalletCards}
      label={forecast ? "Forecast · current cycle" : "Bill estimate · current cycle"}
      badge={cycle?.synthetic ? <SyntheticBadge /> : undefined}
      value={
        forecast && cycle?.state === "estimate" ? (
          <span data-testid="dashboard-forecast">
            {formatInteger(forecast.likely)} <span className="text-base font-semibold text-muted-foreground">units likely</span>
          </span>
        ) : usage ? (
          <>
            {unitsText(usage.totalUnits, 0).replace(" kWh", "")} <span className="text-base font-semibold text-muted-foreground">units so far</span>
          </>
        ) : (
          <span className="text-xl text-muted-foreground">{cycle ? "Not ready" : "No connection yet"}</span>
        )
      }
      detail={
        forecast && cycle?.state === "estimate"
          ? `${formatInteger(forecast.low)} to ${formatInteger(forecast.high)} units by your next reading on ${formatDate(cycle.nextReadingDate)} on "${cycle.connection.nickname}"${charges ? `. Estimated charges before taxes for the likely figure: ${charges}` : ""}. Not a bill total. ${budgetUnits ? `Unit budget: ${formatInteger(Number(budgetUnits))} units per cycle. ` : ""}Rupee budgets stay off until every charge is confirmed.`
          : cycle
          ? `${usage && "start" in cycle ? `Since ${formatDate(cycle.start.date)} on "${cycle.connection.nickname}". ` : ""}${CYCLE_STATUS[cycle.state]} ${budgetUnits ? `Unit budget: ${formatInteger(Number(budgetUnits))} units per cycle. ` : ""}Rupee budgets stay off until every charge is confirmed.`
          : "Add a connection to estimate your current bill."
      }
      footer={
        cycle ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <Link href={`/connections/${cycle.connection.id}/estimate`} className="text-[0.8125rem] font-medium text-primary hover:underline" data-testid="dashboard-estimate-link">
              Open bill estimate →
            </Link>
            <Link href={`/forecast?connection=${cycle.connection.id}`} className="text-[0.8125rem] font-medium text-primary hover:underline" data-testid="dashboard-forecast-link">
              Forecast →
            </Link>
            <Link href={`/budget?connection=${cycle.connection.id}`} className="text-[0.8125rem] font-medium text-primary hover:underline" data-testid="dashboard-budget-link">
              Unit budget →
            </Link>
          </div>
        ) : undefined
      }
    />
  );
}

async function DashboardContent() {
  const user = await requireUser();
  const data = await getServices().dashboard.getDashboard(user.id);
  const { connections, usage } = data;
  const hasConnections = connections.total > 0;
  const firstName = data.displayName.split(" ")[0];
  const primary = usage.find((u) => u.hasUsage) ?? usage[0] ?? null;
  const alertCount = await getAlertCount();
  const alerts = [
    ...(alertCount > 0
      ? [{ id: "alerts", icon: BellRing, text: `${alertCount} ${alertCount === 1 ? "alert" : "alerts"} for your connections.`, href: "/alerts", cta: "Open alerts" }]
      : []),
    ...usage.flatMap((u) => [
    ...(u.overdueDays !== null
      ? [{ id: `${u.connectionId}:overdue`, icon: BellRing, text: `No reading for ${u.overdueDays} days on "${u.nickname}".`, href: `/readings?connection=${u.connectionId}`, cta: "Record a reading" }]
      : []),
    ...(u.unusualCount > 0
      ? [{ id: `${u.connectionId}:unusual`, icon: AlertTriangle, text: `${u.unusualCount} unusually high period${u.unusualCount > 1 ? "s" : ""} on "${u.nickname}" in the last 90 days.`, href: `/connections/${u.connectionId}/timeline`, cta: "Review" }]
      : []),
    ]),
  ];
  const trend = primary?.trend ?? null;
  const estimateConnectionId = primary?.connectionId ?? null;
  // Uses the next reading date saved for the cycle (P3-10), so the forecast shows here once it is confirmed.
  const forecastResult = estimateConnectionId ? await getServices().estimates.forecastCycle(user.id, estimateConnectionId) : null;
  const forecastView = forecastResult?.ok ? forecastResult.value : null;
  const budgetResult = estimateConnectionId ? await getServices().budgets.active(user.id, estimateConnectionId) : null;
  const budgetUnits = budgetResult?.ok ? (budgetResult.value?.units ?? null) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Dashboard"
        title={`${greeting()}, ${firstName}`}
        description={primary ? `Here's your electricity at a glance. Showing: ${primary.nickname}.` : "Here's your electricity at a glance."}
        actions={
          <div className="flex flex-wrap gap-2">
            {hasConnections ? (
              <Button asChild variant="outline">
                <Link href="/readings">
                  <Gauge data-icon="inline-start" /> Record reading
                </Link>
              </Button>
            ) : null}
            <Button asChild>
              <Link href={hasConnections ? "/bills/new" : "/connections/new"}>
                <Plus data-icon="inline-start" /> {hasConnections ? "Add bill" : "Add connection"}
              </Link>
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={PlugZap}
          label="Connections"
          value={formatInteger(connections.total)}
          detail={hasConnections ? `${connections.active} active · ${connections.inactive} inactive` : "Add your first electricity connection"}
          footer={
            <Link href="/connections" className="text-[0.8125rem] font-medium text-primary hover:underline">
              Manage connections →
            </Link>
          }
        />
        <StatCard
          icon={Gauge}
          label="Daily average · last 30 days"
          badge={primary?.last30.dailyAverage ? <EstimatedBadge /> : undefined}
          value={
            primary?.last30.dailyAverage ? (
              <>
                {unitsText(primary.last30.dailyAverage).replace(" kWh", "")}{" "}
                <span className="text-base font-semibold text-muted-foreground">kWh/day</span>
              </>
            ) : (
              <span className="text-xl text-muted-foreground">Not enough readings</span>
            )
          }
          detail={
            primary?.last30.units
              ? `≈ ${unitsText(primary.last30.units, 0)} in the covered ${Math.round(primary.last30.coverage * 30)} of 30 days`
              : "Record two readings a few days apart to see your usage."
          }
        />
        <StatCard
          icon={trend && trend.changePercent !== null && trend.changePercent < 0 ? TrendingDown : TrendingUp}
          label="Trend · 30 days vs previous 30"
          badge={trend ? <EstimatedBadge /> : undefined}
          value={
            trend && trend.changePercent !== null ? (
              `${trend.changePercent > 0 ? "+" : ""}${trend.changePercent}%`
            ) : (
              <span className="text-xl text-muted-foreground">Not enough data</span>
            )
          }
          detail={
            trend
              ? `${unitsText(trend.recentDailyAverage)}/day now vs ${unitsText(trend.previousDailyAverage)}/day before`
              : "Needs readings covering most of the last two months."
          }
        />
        <EstimateCard view={forecastView} budgetUnits={budgetUnits} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="min-w-0 shadow-card xl:col-span-2">
          <CardHeader>
            <CardTitle className="text-base font-semibold">Weekly usage{primary ? ` · ${primary.nickname}` : ""}</CardTitle>
            <CardDescription>
              From your confirmed meter readings. Usage between two readings is spread evenly over the days in between.
            </CardDescription>
            {primary?.hasUsage ? (
              <CardAction>
                <EstimatedBadge />
              </CardAction>
            ) : null}
          </CardHeader>
          <CardContent>
            {primary?.hasUsage ? (
              <>
                <UsageChart
                  buckets={toChartBuckets(primary.weekly, "week")}
                  periodLabel="Week"
                  caption={`Estimated weekly electricity usage for ${primary.nickname} over the last 12 weeks, in kWh. Weeks without readings are shown as no data.`}
                />
                <p className="mt-3 text-[0.8125rem]">
                  <Link href={`/connections/${primary.connectionId}/timeline`} className="font-medium text-primary hover:underline">
                    Open the full timeline →
                  </Link>
                </p>
              </>
            ) : (
              <EmptyState
                icon={Gauge}
                title={hasConnections ? "Not enough readings yet" : "No connection yet"}
                description={
                  hasConnections
                    ? "Usage appears once a meter has at least two confirmed readings. Record one now and another in a few days."
                    : "Add a connection, then record meter readings to see your usage here."
                }
                className="border-0 py-10 shadow-none"
                action={
                  <Button asChild>
                    <Link href={hasConnections ? "/readings" : "/connections/new"}>
                      <Plus data-icon="inline-start" /> {hasConnections ? "Record a reading" : "Add connection"}
                    </Link>
                  </Button>
                }
              />
            )}
          </CardContent>
        </Card>

        <div className="min-w-0 space-y-4">
          {alerts.length ? (
            <Card className="shadow-card">
              <CardHeader>
                <CardTitle className="text-base font-semibold">Needs attention</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-3">
                  {alerts.map(({ id, icon: Icon, text, href, cta }) => (
                    <li key={id} className="flex gap-3 text-sm">
                      <Icon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                      <span>
                        {text}{" "}
                        <Link href={href} className="font-medium text-primary hover:underline">
                          {cta}
                        </Link>
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="text-base font-semibold">Get set up</CardTitle>
              <CardDescription>A few steps to start understanding your electricity.</CardDescription>
            </CardHeader>
            <CardContent>
              <SetupChecklist
                steps={[
                  { title: "Add your electricity connection", description: "Provider, reference number and meter details.", done: hasConnections, href: "/connections/new" },
                  { title: "Record a meter reading", description: "Start your personal consumption timeline.", done: data.progress.hasReadings, href: "/readings" },
                  { title: "Add your latest bill", description: "Upload a photo or PDF, or enter it manually.", done: data.progress.hasBills, href: "/bills/new" },
                  { title: "Set a monthly budget", description: "Get a daily unit allowance.", done: false, comingSoon: true },
                ]}
              />
            </CardContent>
          </Card>

          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="text-base font-semibold">Recent activity</CardTitle>
            </CardHeader>
            <CardContent>
              <RecentActivity items={data.recentActivity} />
            </CardContent>
          </Card>
        </div>
      </div>

      {primary?.lastReadingAt ? (
        <p className="text-xs text-muted-foreground">
          <ReceiptText className="me-1 inline size-3.5" aria-hidden="true" />
          Last confirmed reading for {primary.nickname}: {formatDate(primary.lastReadingAt)}.
        </p>
      ) : null}

      {!hasConnections ? (
        <EmptyState
          icon={Zap}
          title="Add your first connection"
          description="Connections are the electricity meters you want to track — your home, your shop or your parents' house."
          action={
            <Button asChild>
              <Link href="/connections/new">
                <Plus data-icon="inline-start" /> Add connection
              </Link>
            </Button>
          }
        />
      ) : null}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <PanelSkeleton lines={1} className="border-0 bg-transparent p-0 shadow-none" />
      <CardGridSkeleton />
      <div className="grid gap-4 xl:grid-cols-3">
        <PanelSkeleton className="h-80 xl:col-span-2" lines={6} />
        <PanelSkeleton className="h-80" lines={5} />
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardContent />
    </Suspense>
  );
}
