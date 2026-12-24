import { ArrowLeft, Gauge } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { formatDecimal } from "@/domain/shared/decimal";
import { formatDate } from "@/lib/utils/format";
import { monthLabel } from "@/lib/utils/usage-format";
import { requireUser } from "@/modules/auth/server";
import {
  CycleStates,
  CycleSummary,
  cycleRequest,
  NextDateForm,
  type Query,
} from "@/modules/estimates/cycle-view";
import {
  EstimateRefusal,
  EstimateResult,
} from "@/modules/estimates/estimate-view";
import { SyntheticRatesBanner } from "@/modules/estimates/synthetic-banner";
import { getServices } from "@/services";
import type { CycleView } from "@/services/estimate-service";

export const metadata: Metadata = { title: "Bill estimate" };

function CycleBody({ view, query }: { view: CycleView; query: Query }) {
  const id = view.connection.id;
  if (view.state !== "estimate")
    return <CycleStates view={view} query={query} />;
  return (
    <>
      <CycleSummary view={view} />
      <NextDateForm view={view} value={view.nextReadingDate} error={null} />
      <p className="text-sm text-muted-foreground" data-testid="estimate-scope">
        Estimate for the {formatDecimal(view.usage.totalUnits)} units used from{" "}
        {formatDate(view.start.date)} to {formatDate(view.usage.latest.date)},
        billed in {monthLabel(view.billingMonth)}. This is not a forecast: units
        used after your latest reading are not included, and more usage can move
        the bill into a higher slab.{" "}
        <Link
          href={`/forecast?connection=${id}&nextReadingDate=${view.nextReadingDate}`}
          className="font-medium text-primary hover:underline"
        >
          See the forecast for the whole cycle
        </Link>
        .
      </p>
      {view.outcome.status === "estimated" ? (
        <EstimateResult outcome={view.outcome} synthetic={view.synthetic} />
      ) : (
        <EstimateRefusal
          reason={view.outcome.reason}
          message={view.outcome.message}
          connectionId={id}
        />
      )}
    </>
  );
}

async function Estimate({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Query>;
}) {
  const [{ id }, query, user] = await Promise.all([
    params,
    searchParams,
    requireUser(),
  ]);
  const result = await getServices().estimates.currentCycle(
    user.id,
    id,
    cycleRequest(query),
  );
  if (!result.ok) {
    if (result.error.code === "NOT_FOUND") notFound();
    throw new Error(result.error.message);
  }
  const view = result.value;
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Bill estimate"
        title={view.connection.nickname}
        description={`${view.connection.providerName ?? "Unknown provider"}. Estimated charges before taxes for the usage so far in this billing cycle.`}
        actions={
          <Button asChild variant="outline">
            <Link href={`/readings?connection=${id}`}>
              <Gauge data-icon="inline-start" /> Record reading
            </Link>
          </Button>
        }
      />
      {view.synthetic ? <SyntheticRatesBanner /> : null}
      <CycleBody view={view} query={query} />
    </div>
  );
}

async function BackLink({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Link
      href={`/connections/${id}`}
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" aria-hidden="true" /> Connection
    </Link>
  );
}

export default function EstimatePage({
  params,
  searchParams,
}: PageProps<"/connections/[id]/estimate">) {
  return (
    <div className="space-y-6">
      <Suspense fallback={<span className="block h-5" />}>
        <BackLink params={params} />
      </Suspense>
      <Suspense fallback={<PanelSkeleton lines={8} />}>
        <Estimate params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
