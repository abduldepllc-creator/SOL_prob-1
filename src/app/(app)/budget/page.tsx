import { PlugZap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { EmptyState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { BudgetState, BudgetStatus } from "@/domain/budget/budget";
import { formatDate } from "@/lib/utils/format";
import { requireUser } from "@/modules/auth/server";
import { endBudgetAction, setBudgetAction } from "@/modules/budget/actions";
import { BudgetForm } from "@/modules/budget/budget-form";
import { CycleStates, CycleSummary, cycleRequest, NextDateForm, one, type Query } from "@/modules/estimates/cycle-view";
import { ConnectionNav, ForecastInsufficient } from "@/modules/estimates/forecast-view";
import { getServices } from "@/services";
import type { ForecastView } from "@/services/estimate-service";

export const metadata: Metadata = { title: "Unit budget" };

const STATE_BADGE: Record<BudgetState, { label: string; variant: "success" | "info" | "warning" | "muted" }> = {
  on_track: { label: "On track", variant: "success" },
  met: { label: "Met", variant: "success" },
  may_go_over: { label: "Could go over", variant: "info" },
  likely_over: { label: "Likely over", variant: "warning" },
  cannot_meet: { label: "Out of reach this cycle", variant: "warning" },
  exceeded: { label: "Over budget", variant: "warning" },
  no_forecast: { label: "No forecast yet", variant: "muted" },
};

const whole = (n: number) => Math.round(n).toLocaleString("en-PK");
const perDay = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-PK", { maximumFractionDigits: 1 });

function BudgetStatusCard({ status, forecast }: { status: BudgetStatus; forecast: ForecastView["forecast"] }) {
  const badge = STATE_BADGE[status.state];
  const f = forecast?.status === "forecast" ? forecast : null;
  const items: [string, string, string][] = [
    ["Used so far", `${whole(status.usedSoFar)} units`, "budget-used"],
    ["Budget", `${whole(status.budgetUnits)} units`, "budget-units"],
    ["Left", `${whole(status.remaining)} units`, "budget-left"],
    ["Days left", String(status.daysLeft), "budget-days-left"],
    ["Daily units to stay within", status.dailyAllowance === null ? "—" : `${perDay(status.dailyAllowance)} a day`, "budget-daily"],
    ["Used a day so far", `${perDay(status.usedPerDay)} a day`, "budget-per-day"],
  ];
  return (
    <Card className="shadow-card" data-testid="budget-status" data-state={status.state}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base font-semibold">{status.headline}</CardTitle>
          <Badge variant={badge.variant}>{badge.label}</Badge>
        </div>
        <CardDescription data-testid="budget-detail">{status.detail}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          {items.map(([label, value, id]) => (
            <div key={id} className="rounded-lg border px-3 py-2">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="numeric text-lg font-semibold" data-testid={id}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
        {f ? (
          <div className="text-sm" data-testid="budget-forecast">
            <p className="font-medium">Forecast against your budget</p>
            <p className="text-muted-foreground">
              Low {whole(f.low)} · likely {whole(f.likely)} · high {whole(f.high)} units, against {whole(status.budgetUnits)}.
            </p>
          </div>
        ) : null}
        {status.closestTarget !== null ? (
          <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm" data-testid="budget-target">
            Closest realistic target for this cycle: about <strong>{whole(status.closestTarget)} units</strong>.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

async function Budget({ searchParams }: { searchParams: Promise<Query> }) {
  const [query, user] = await Promise.all([searchParams, requireUser()]);
  const services = getServices();
  const connections = await services.connections.list(user.id);
  if (connections.length === 0) {
    return (
      <EmptyState
        icon={PlugZap}
        title="No connections yet"
        description="Add a connection to set a unit budget for it."
        action={
          <Button asChild>
            <Link href="/connections/new">Add connection</Link>
          </Button>
        }
      />
    );
  }
  const requested = one(query.connection);
  const selected = connections.find((c) => c.id === requested) ?? connections.find((c) => c.status === "active") ?? connections[0];
  if (requested && selected.id !== requested) notFound();

  const result = await services.budgets.view(user.id, selected.id, cycleRequest(query));
  if (!result.ok) {
    if (result.error.code === "NOT_FOUND") notFound();
    throw new Error(result.error.message);
  }
  const { budget, forecast: view, status } = result.value;
  const cycle = view.cycle;
  const hidden = { connection: selected.id };

  return (
    <div className="space-y-6">
      <ConnectionNav connections={connections} selectedId={selected.id} basePath="/budget" />
      <Card className="shadow-card" data-testid="budget-form">
        <CardHeader>
          <CardTitle className="text-base font-semibold">{budget ? "Your unit budget" : "Set a unit budget"}</CardTitle>
          <CardDescription>
            {budget
              ? `${Number(budget.units).toLocaleString("en-PK")} units per billing cycle on “${selected.nickname}”, since ${formatDate(budget.createdAt)}.`
              : `A number of units per billing cycle for “${selected.nickname}”. One budget per connection; it applies to every cycle until you change or remove it.`}{" "}
            Units only: rupee budgets stay off until every charge on the bill can be confirmed.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <BudgetForm
            key={budget?.id ?? "new"}
            current={budget?.units ?? null}
            setAction={setBudgetAction.bind(null, selected.id)}
            endAction={budget ? endBudgetAction.bind(null, selected.id) : null}
          />
        </CardContent>
      </Card>

      {budget ? (
        cycle.state === "estimate" ? (
          <>
            <CycleSummary view={cycle} />
            <NextDateForm view={cycle} value={cycle.nextReadingDate} error={null} page="budget" submitLabel="Update" />
            {status ? <BudgetStatusCard status={status} forecast={view.forecast} /> : null}
            {view.forecast?.status === "insufficient" ? <ForecastInsufficient forecast={view.forecast} connectionId={selected.id} /> : null}
            <p className="text-sm text-muted-foreground">
              <Link href={`/forecast?connection=${selected.id}&nextReadingDate=${cycle.nextReadingDate}`} className="font-medium text-primary hover:underline">
                See the forecast
              </Link>{" "}
              for how the low, likely and high figures are worked out.
            </p>
          </>
        ) : (
          <CycleStates view={cycle} query={query} hidden={hidden} page="budget" submitLabel="Show budget progress" />
        )
      ) : null}
    </div>
  );
}

export default function BudgetPage({ searchParams }: PageProps<"/budget">) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Plan"
        title="Unit budget"
        description="A units budget for each billing cycle: what you have used, the forecast against it, and the daily units to stay within it."
      />
      <Suspense fallback={<PanelSkeleton lines={8} />}>
        <Budget searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
