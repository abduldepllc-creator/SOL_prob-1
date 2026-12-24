import { BellOff, Info, PlugZap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { AlertGroup, VisibleAlert } from "@/domain/alerts/alerts";
import { formatDayKey } from "@/domain/shared/time";
import { dismissAlertAction } from "@/modules/alerts/actions";
import { getAlerts } from "@/modules/alerts/server";
import { requireUser } from "@/modules/auth/server";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Alerts" };

const whole = (n: number) => Math.round(n).toLocaleString("en-PK");

function AlertItem({ alert }: { alert: VisibleAlert }) {
  return (
    <li className="space-y-2 rounded-lg border p-4" data-testid="alert" data-type={alert.type} data-key={alert.key} data-severity={alert.severity}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">{alert.title}</h3>
        {alert.returned ? (
          <Badge variant="info" data-testid="alert-returned">
            Back: it has got worse since you dismissed it
          </Badge>
        ) : null}
      </div>
      <p className="text-sm" data-testid="alert-what">
        {alert.what}
      </p>
      <p className="text-sm text-muted-foreground" data-testid="alert-why">
        {alert.why}
      </p>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button asChild size="sm">
          <Link href={alert.next.href} data-testid="alert-next">
            {alert.next.label}
          </Link>
        </Button>
        <form action={dismissAlertAction.bind(null, alert.connectionId, alert.key)}>
          <Button type="submit" size="sm" variant="ghost" data-testid="alert-dismiss">
            Dismiss
          </Button>
        </form>
      </div>
    </li>
  );
}

function Group({ group }: { group: AlertGroup }) {
  const { unitsSoFar, forecast } = group.summary;
  return (
    <Card className="shadow-card" data-testid="alert-group" data-connection={group.connectionId}>
      <CardHeader>
        <CardTitle className="text-base font-semibold" data-testid="alert-group-name">
          {group.nickname}
        </CardTitle>
        {unitsSoFar !== null || forecast ? (
          <CardDescription data-testid="alert-group-summary">
            {unitsSoFar !== null ? `This cycle so far: ${whole(unitsSoFar)} units.` : null}
            {unitsSoFar !== null && forecast ? " " : null}
            {forecast ? `Forecast for the cycle: low ${whole(forecast.low)}, likely ${whole(forecast.likely)}, high ${whole(forecast.high)} units.` : null}
          </CardDescription>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        {group.confidenceNote ? (
          <p className="flex gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm" data-testid="alert-confidence">
            <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{group.confidenceNote}</span>
          </p>
        ) : null}
        <ul className="space-y-3">
          {group.alerts.map((a) => (
            <AlertItem key={a.key} alert={a} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

async function Alerts() {
  const user = await requireUser();
  const connections = await getServices().connections.list(user.id);
  if (connections.length === 0) {
    return (
      <EmptyState
        icon={PlugZap}
        title="No connections yet"
        description="Add a connection, then its bills and meter readings, and alerts will appear here when something needs a look."
        action={
          <Button asChild>
            <Link href="/connections/new">Add connection</Link>
          </Button>
        }
      />
    );
  }
  const view = await getAlerts();
  if (!view) throw new Error("Alerts could not be worked out.");
  return (
    <div className="space-y-6">
      {view.groups.length === 0 ? (
        <div data-testid="alerts-empty">
          <EmptyState
            icon={BellOff}
            title="No alerts right now"
            description="Nothing needs a look today. Alerts appear here when a bill or meter reading is due soon, when use is higher than on your last bill, near a slab limit or your budget, or when the forecast changes."
          />
        </div>
      ) : (
        view.groups.map((g) => <Group key={g.connectionId} group={g} />)
      )}
      <p className="text-xs text-muted-foreground" data-testid="alerts-footnote">
        Worked out from your own bills and readings when you open BijliWise, for {formatDayKey(view.today)} (Pakistan time). Nothing is sent by email
        or SMS. A dismissed alert comes back once, only if it gets worse; a new billing cycle or a new bill starts fresh.
      </p>
    </div>
  );
}

export default function AlertsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Understand"
        title="Alerts"
        description="Bill and meter reading reminders, and a note when your use, a limit, your budget or the forecast needs a look."
      />
      <Suspense fallback={<PanelSkeleton lines={6} />}>
        <Alerts />
      </Suspense>
    </div>
  );
}
