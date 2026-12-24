import { Gauge, PlugZap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { EmptyState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/utils/format";
import { monthLabel } from "@/lib/utils/usage-format";
import { requireUser } from "@/modules/auth/server";
import { CycleStates, CycleSummary, cycleRequest, NextDateForm, one, type Query } from "@/modules/estimates/cycle-view";
import {
  ConnectionNav,
  ForecastCharges,
  ForecastInsufficient,
  ForecastMethod,
  ForecastUnits,
  ForecastWarnings,
} from "@/modules/estimates/forecast-view";
import { SyntheticRatesBanner } from "@/modules/estimates/synthetic-banner";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Forecast" };

async function Forecast({ searchParams }: { searchParams: Promise<Query> }) {
  const [query, user] = await Promise.all([searchParams, requireUser()]);
  const services = getServices();
  const connections = await services.connections.list(user.id);
  if (connections.length === 0) {
    return (
      <EmptyState
        icon={PlugZap}
        title="No connections yet"
        description="Add a connection, your last bill and a reading to see a forecast."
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

  const result = await services.estimates.forecastCycle(user.id, selected.id, cycleRequest(query));
  if (!result.ok) {
    if (result.error.code === "NOT_FOUND") notFound();
    throw new Error(result.error.message);
  }
  const { cycle, forecast, charges, warnings } = result.value;
  const hidden = { connection: selected.id };

  return (
    <div className="space-y-6">
      <ConnectionNav connections={connections} selectedId={selected.id} basePath="/forecast" />
      {cycle.synthetic ? <SyntheticRatesBanner /> : null}
      {cycle.state === "needs_reading" && forecast?.status === "insufficient" ? (
        <>
          <CycleSummary view={cycle} />
          <ForecastInsufficient forecast={forecast} connectionId={selected.id} />
        </>
      ) : cycle.state !== "estimate" ? (
        <CycleStates view={cycle} query={query} hidden={hidden} page="forecast" submitLabel="Show forecast" />
      ) : (
        <>
          <CycleSummary view={cycle} />
          <NextDateForm view={cycle} value={cycle.nextReadingDate} error={null} page="forecast" submitLabel="Update forecast" />
          <p className="text-sm text-muted-foreground" data-testid="forecast-scope">
            Forecast for the whole cycle, from {formatDate(cycle.start.date)} to your next reading date, {formatDate(cycle.nextReadingDate)}, billed in{" "}
            {monthLabel(cycle.billingMonth)}. Units come first; charges are “Estimated charges before taxes” for each figure. Neither is a bill total.
          </p>
          {forecast?.status === "insufficient" ? <ForecastInsufficient forecast={forecast} connectionId={selected.id} /> : null}
          {forecast?.status === "forecast" ? (
            <>
              <ForecastUnits forecast={forecast} />
              <ForecastWarnings warnings={warnings} />
              {charges ? <ForecastCharges charges={charges} synthetic={cycle.synthetic} connectionId={selected.id} /> : null}
            </>
          ) : null}
        </>
      )}
      <ForecastMethod />
    </div>
  );
}

export default function ForecastPage({ searchParams }: PageProps<"/forecast">) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Plan"
        title="Forecast"
        description="Expected units for the current billing cycle, with a low, likely and high figure, and the estimated charges before taxes for each."
        actions={
          <Button asChild variant="outline">
            <Link href="/readings">
              <Gauge data-icon="inline-start" /> Record reading
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<PanelSkeleton lines={8} />}>
        <Forecast searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
