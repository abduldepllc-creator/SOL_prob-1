import { FileText, PlugZap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { EmptyState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import type { RawChange } from "@/domain/simulator/simulate";
import { requireUser } from "@/modules/auth/server";
import { one, type Query } from "@/modules/estimates/cycle-view";
import { ConnectionNav } from "@/modules/estimates/forecast-view";
import { ChangeForm, RAW_KEYS, SimulationResultView, SimulatorMethod, StartCard } from "@/modules/simulator/simulator-view";
import { getServices } from "@/services";

export const metadata: Metadata = { title: "Energy simulator" };

async function Simulator({ searchParams }: { searchParams: Promise<Query> }) {
  const [query, user] = await Promise.all([searchParams, requireUser()]);
  const raw: RawChange = {};
  for (const key of RAW_KEYS) {
    const v = one(query[key]);
    if (v !== undefined) raw[key] = v;
  }
  const submitted = one(query.go) === "1";
  const services = getServices();
  const result = await services.simulator.view(user.id, { connectionId: one(query.connection), change: submitted ? raw : null });
  if (!result.ok) {
    if (result.error.code === "NOT_FOUND") notFound();
    throw new Error(result.error.message);
  }
  const view = result.value;
  if (!view.connection) {
    return (
      <EmptyState
        icon={PlugZap}
        title="No connections yet"
        description="Add a connection and your last bill to try a change."
        action={
          <Button asChild>
            <Link href="/connections/new">Add connection</Link>
          </Button>
        }
      />
    );
  }
  const connections = await services.connections.list(user.id);
  const nav = <ConnectionNav connections={connections} selectedId={view.connection.id} basePath="/simulator" />;
  if (!view.start) {
    return (
      <div className="space-y-6">
        {nav}
        <EmptyState
          icon={FileText}
          title="Nothing to start from yet"
          description={view.noStart ?? "Add your last bill to start."}
          action={
            <Button asChild>
              <Link href={`/bills/new?connection=${view.connection.id}`}>Add bill</Link>
            </Button>
          }
        />
      </div>
    );
  }
  const errors = view.result?.status === "invalid" ? view.result.errors : {};
  return (
    <div className="space-y-6">
      {nav}
      <StartCard start={view.start} synthetic={view.synthetic} />
      <ChangeForm connectionId={view.connection.id} start={view.start} raw={raw} errors={errors} peakHours={view.peakHours} />
      {view.result?.status === "ok" ? <SimulationResultView result={view.result} synthetic={view.synthetic} name={raw.name?.trim() || "Appliance"} /> : null}
      <SimulatorMethod />
    </div>
  );
}

export default function SimulatorPage({ searchParams }: PageProps<"/simulator">) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Plan"
        title="Energy simulator"
        description="Change how you use one appliance and see the estimated units and charges before and after. Nothing is saved."
      />
      <Suspense fallback={<PanelSkeleton lines={8} />}>
        <Simulator searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
