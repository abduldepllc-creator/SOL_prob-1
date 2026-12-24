import { AlertTriangle, ArrowLeft, CalendarX2, Gauge, Plus, ReceiptText, Replace, TrendingDown, TrendingUp, Wrench } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { UsageChart } from "@/components/charts/usage-chart";
import { EmptyState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Granularity } from "@/domain/readings/usage";
import { formatDecimal } from "@/domain/shared/decimal";
import { cn } from "@/lib/utils";
import { formatDate, formatDateTime } from "@/lib/utils/format";
import { formatRupees } from "@/lib/utils/money";
import { monthLabel, toChartBuckets, unitsText } from "@/lib/utils/usage-format";
import { requireUser } from "@/modules/auth/server";
import { METERING_MODE_LABELS } from "@/modules/connections/labels";
import { getServices } from "@/services";
import type { TimelineEvent } from "@/services/usage-service";

export const metadata: Metadata = { title: "Usage timeline" };

const VIEWS: { key: Granularity; label: string; caption: string }[] = [
  { key: "day", label: "Daily", caption: "Estimated units per day, last 30 days" },
  { key: "week", label: "Weekly", caption: "Estimated units per week, last 12 weeks" },
  { key: "month", label: "Monthly", caption: "Estimated units per month, last 12 months" },
];

function settingValue(setting: string, value: string) {
  return setting === "metering_mode" ? (METERING_MODE_LABELS[value as keyof typeof METERING_MODE_LABELS] ?? value) : value;
}

function EventRow({ event }: { event: TimelineEvent }) {
  switch (event.type) {
    case "reading":
      return (
        <EventShell icon={Gauge} at={event.at} muted={event.superseded}>
          <span className="font-medium">
            {event.kind === "opening" ? "Opening reading" : event.kind === "closing" ? "Final reading" : "Reading"}{" "}
            <span className={cn("numeric", event.superseded && "line-through")}>
              {event.values.map((v) => formatDecimal(v.value)).join(" / ")}
            </span>
          </span>
          <span className="flex flex-wrap gap-1.5">
            {event.superseded ? <Badge variant="outline">Corrected later</Badge> : null}
            {event.source === "correction" ? <Badge variant="outline">Correction</Badge> : null}
            {event.status === "unconfirmed" && !event.superseded ? <Badge variant="destructive">Unconfirmed</Badge> : null}
            {event.unusual ? <Badge variant="outline">Unusually high</Badge> : null}
          </span>
          <span className="text-muted-foreground">
            {event.meterLabel}
            {event.units !== null && !event.superseded ? ` · ${unitsText(event.units)} since previous` : ""}
            {event.correctionReason ? ` · ${event.correctionReason}` : ""}
          </span>
        </EventShell>
      );
    case "bill":
      return (
        <EventShell icon={ReceiptText} at={event.at} dateOnly>
          <Link href={`/bills/${event.id}`} className="font-medium hover:underline">
            Bill for {monthLabel(event.billingMonth)}
          </Link>
          <span className="text-muted-foreground">
            {formatRupees(event.amountPayablePaisa)}
            {event.unitsBilled ? ` · ${formatDecimal(event.unitsBilled)} units billed` : ""}
          </span>
        </EventShell>
      );
    case "meter_installed":
    case "meter_removed":
      return (
        <EventShell icon={Replace} at={event.at} dateOnly>
          <span className="font-medium">{event.type === "meter_installed" ? "Meter installed" : "Meter removed"}</span>
          <span className="text-muted-foreground">{event.meterLabel}</span>
        </EventShell>
      );
    case "setting_corrected":
      return (
        <EventShell icon={Wrench} at={event.at}>
          <span className="font-medium">
            {event.setting === "multiplier" ? "Multiplier" : "Metering mode"} corrected: {settingValue(event.setting, event.oldValue)} →{" "}
            {settingValue(event.setting, event.newValue)}
          </span>
          <span className="text-muted-foreground">{event.reason}</span>
        </EventShell>
      );
    case "missing":
      return (
        <EventShell icon={CalendarX2} at={event.at} dateOnly>
          <span className="font-medium">
            {event.to ? `No readings for ${event.days} days` : `No reading for ${event.days} days so far`}
          </span>
          <span className="text-muted-foreground">Usage in this period is unknown, not zero.</span>
        </EventShell>
      );
  }
}

function EventShell({
  icon: Icon,
  at,
  dateOnly,
  muted,
  children,
}: {
  icon: typeof Gauge;
  at: string;
  dateOnly?: boolean;
  muted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className={cn("flex gap-3 py-3", muted && "opacity-60")}>
      <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-secondary-foreground">
        <Icon className="size-4" aria-hidden="true" />
      </div>
      <div className="flex min-w-0 flex-col gap-1 text-sm">
        <time dateTime={at} className="text-xs text-muted-foreground">
          {dateOnly ? formatDate(at) : formatDateTime(at)}
        </time>
        {children}
      </div>
    </li>
  );
}

async function Timeline({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const [{ id }, query, user] = await Promise.all([params, searchParams, requireUser()]);
  const result = await getServices().usage.connectionUsage(user.id, id);
  if (!result.ok) notFound();
  const usage = result.value;
  const view = VIEWS.find((v) => v.key === query.view) ?? VIEWS[1];
  const series = usage.series[view.key];
  const trend = usage.trend;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Usage timeline"
        title={usage.connection.nickname}
        description="Usage between two readings is spread evenly over the days in between, so daily figures are estimates."
        actions={
          <Button asChild>
            <Link href={`/readings?connection=${id}`}>
              <Plus data-icon="inline-start" /> Add reading
            </Link>
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="shadow-card">
          <CardHeader>
            <CardDescription>Latest daily average</CardDescription>
            <CardTitle className="numeric text-2xl">
              {usage.latest?.dailyAverage ? unitsText(usage.latest.dailyAverage) : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {usage.latest ? `Last reading ${formatDateTime(usage.latest.readAt)}` : "No readings yet"}
          </CardContent>
        </Card>
        <Card className="shadow-card">
          <CardHeader>
            <CardDescription>Trend (last 30 days vs the 30 before)</CardDescription>
            <CardTitle className="numeric flex items-center gap-2 text-2xl">
              {trend && trend.changePercent !== null ? (
                <>
                  {trend.changePercent >= 0 ? <TrendingUp className="size-5" aria-hidden="true" /> : <TrendingDown className="size-5" aria-hidden="true" />}
                  {trend.changePercent > 0 ? "+" : ""}
                  {trend.changePercent}%
                </>
              ) : (
                "—"
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {trend
              ? `${unitsText(trend.recentDailyAverage)}/day now, ${unitsText(trend.previousDailyAverage)}/day before`
              : "Needs readings covering at least half of both periods."}
          </CardContent>
        </Card>
        <Card className="shadow-card">
          <CardHeader>
            <CardDescription>Missing periods</CardDescription>
            <CardTitle className="numeric text-2xl">{usage.missing.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Gaps longer than {usage.thresholdDays} days without a reading.
          </CardContent>
        </Card>
      </div>

      <Card className="shadow-card">
        <CardHeader className="gap-3 sm:flex sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-base font-semibold">Usage</CardTitle>
            <CardDescription>{view.caption}</CardDescription>
          </div>
          <nav aria-label="Chart period" className="inline-flex rounded-lg border p-0.5">
            {VIEWS.map((v) => (
              <Link
                key={v.key}
                href={`/connections/${id}/timeline?view=${v.key}`}
                scroll={false}
                aria-current={v.key === view.key ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1 text-sm font-medium",
                  v.key === view.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {v.label}
              </Link>
            ))}
          </nav>
        </CardHeader>
        <CardContent>
          {usage.hasUsage ? (
            <UsageChart buckets={toChartBuckets(series.buckets, view.key)} caption={view.caption} periodLabel={view.label} />
          ) : (
            <EmptyState
              icon={Gauge}
              title="Not enough readings yet"
              description="Add at least two readings on the same meter to see how much electricity you use."
              className="py-8"
            />
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="min-w-0 shadow-card xl:col-span-2">
          <CardHeader>
            <CardTitle className="text-base font-semibold">Events</CardTitle>
            <CardDescription>Readings, bills and meter changes, newest first.</CardDescription>
          </CardHeader>
          <CardContent>
            {usage.events.length ? (
              <ol className="divide-y" aria-label="Timeline events">
                {usage.events.map((e) => (
                  <EventRow key={`${e.type}:${e.id}`} event={e} />
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
            )}
          </CardContent>
        </Card>

        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <AlertTriangle className="size-4" aria-hidden="true" /> Unusual periods
            </CardTitle>
            <CardDescription>Daily average much higher than your recent usage. Worth a look, not necessarily a problem.</CardDescription>
          </CardHeader>
          <CardContent>
            {usage.unusual.length ? (
              <ul className="divide-y text-sm">
                {usage.unusual.map((u) => (
                  <li key={u.id} className="py-2.5">
                    <p className="font-medium">
                      {formatDate(u.from)} – {formatDate(u.to)}
                    </p>
                    <p className="numeric text-muted-foreground">
                      {unitsText(u.units)} · {unitsText(u.dailyAverage)}/day
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">None found.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

async function BackLink({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Link href={`/connections/${id}`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden="true" /> Connection
    </Link>
  );
}

export default function TimelinePage({ params, searchParams }: PageProps<"/connections/[id]/timeline">) {
  return (
    <div className="space-y-6">
      <Suspense fallback={<span className="block h-5" />}>
        <BackLink params={params} />
      </Suspense>
      <Suspense fallback={<PanelSkeleton lines={8} />}>
        <Timeline params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
