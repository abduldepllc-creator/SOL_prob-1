import { ArrowLeft, Gauge } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PanelSkeleton } from "@/components/feedback/states";
import { FormField, fieldA11y } from "@/components/forms/form-field";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDecimal } from "@/domain/shared/decimal";
import { formatDate } from "@/lib/utils/format";
import { monthLabel } from "@/lib/utils/usage-format";
import { requireUser } from "@/modules/auth/server";
import { EstimateRefusal, EstimateResult, RefusalCard } from "@/modules/estimates/estimate-view";
import { SyntheticRatesBanner } from "@/modules/estimates/synthetic-banner";
import { getServices } from "@/services";
import type { CycleRequest, CycleStart, CycleView } from "@/services/estimate-service";

export const metadata: Metadata = { title: "Bill estimate" };

type Query = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const REGISTER_LABELS = { total: "Reading", peak: "Peak", off_peak: "Off-peak", import: "Import", export: "Export" } as const;

function valuesText(values: { register: keyof typeof REGISTER_LABELS; value: string }[]) {
  return values.map((v) => (values.length > 1 ? `${REGISTER_LABELS[v.register]} ${formatDecimal(v.value)}` : formatDecimal(v.value))).join(" · ");
}

/** Hidden inputs that keep a user-entered start when the next-date form is submitted. */
function StartHidden({ start }: { start: CycleStart }) {
  if (start.source !== "user") return null;
  const names = { total: "startTotal", peak: "startPeak", off_peak: "startOffPeak" } as const;
  return (
    <>
      <input type="hidden" name="startDate" value={start.date} />
      {start.values.map((v) =>
        v.register in names ? <input key={v.register} type="hidden" name={names[v.register as keyof typeof names]} value={v.value} /> : null,
      )}
    </>
  );
}

function CycleSummary({ view }: { view: Extract<CycleView, { start: CycleStart }> }) {
  const usage = "usage" in view ? view.usage : null;
  return (
    <Card className="shadow-card" data-testid="cycle-summary">
      <CardHeader>
        <CardTitle className="text-base font-semibold">Current billing cycle</CardTitle>
        <CardDescription>
          {view.meter?.serialNumber ? `Meter ${view.meter.serialNumber}. ` : ""}Usage from your own confirmed readings on this meter.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-muted-foreground">Cycle start</dt>
            <dd className="font-medium">
              {formatDate(view.start.date)} · {valuesText(view.start.values)}
            </dd>
            <dd className="text-xs text-muted-foreground">
              {view.start.source === "bill" && view.start.bill ? (
                <>
                  Present reading on your{" "}
                  <Link href={`/bills/${view.start.bill.id}`} className="text-primary hover:underline">
                    {monthLabel(view.start.bill.billingMonth)} bill
                  </Link>
                </>
              ) : (
                "Entered by you"
              )}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Latest reading</dt>
            <dd className="font-medium">{usage ? `${formatDate(usage.latest.date)} · ${valuesText(usage.latest.values)}` : "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Usage so far</dt>
            <dd className="numeric text-xl font-bold" data-testid="cycle-usage">
              {usage ? `${formatDecimal(usage.totalUnits)} units` : "—"}
            </dd>
            {usage ? (
              <dd className="text-xs text-muted-foreground">
                {usage.days} days
                {usage.units.kind === "time_of_use" ? ` · peak ${formatDecimal(usage.units.peak)}, off-peak ${formatDecimal(usage.units.offPeak)}` : ""}
              </dd>
            ) : null}
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}

function NextDateForm({ view, value, error }: { view: Extract<CycleView, { usage: unknown }>; value: string; error: string | null }) {
  return (
    <Card className="shadow-card">
      <CardHeader>
        <CardTitle className="text-base font-semibold">Confirm your next reading date</CardTitle>
        <CardDescription>
          The date the meter reader is expected, as printed on your bill. Its month is used as the billing month (adjustments and taxes are set by
          billing month).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form method="get" className="flex flex-wrap items-end gap-3" aria-label="Confirm the next reading date">
          <StartHidden start={view.start} />
          <FormField id="nextReadingDate" label="Next reading date" error={error ?? undefined} className="min-w-52">
            <Input type="date" name="nextReadingDate" defaultValue={value} required {...fieldA11y("nextReadingDate", error ?? undefined)} />
          </FormField>
          <Button type="submit">{view.state === "estimate" ? "Update estimate" : "Show estimate"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

function StartForm({ view, query }: { view: Extract<CycleView, { state: "needs_start" }>; query: Query }) {
  const tou = view.meter?.meteringMode === "time_of_use";
  const error = view.error ?? undefined;
  return (
    <Card className="shadow-card" data-testid="estimate-refusal" data-reason="needs_start">
      <CardHeader>
        <CardTitle className="text-base font-semibold">Where does this cycle start?</CardTitle>
        <CardDescription>
          {view.reason === "bill_without_reading" && view.lastBill ? (
            <>
              Your{" "}
              <Link href={`/bills/${view.lastBill.id}`} className="text-primary hover:underline">
                {monthLabel(view.lastBill.billingMonth)} bill
              </Link>{" "}
              has no present reading saved. Add it to the bill, or enter the cycle start below.
            </>
          ) : (
            "The cycle starts at the present reading and reading date printed on your last bill. Add that bill, or enter the start below."
          )}{" "}
          Without a start, no estimate is shown.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Button asChild variant="outline">
          <Link href={`/bills/new?connection=${view.connection.id}`}>Add your last bill</Link>
        </Button>
        <form method="get" className="grid gap-3 sm:grid-cols-3" aria-label="Cycle start">
          <FormField id="startDate" label="Start reading date" error={error}>
            <Input type="date" name="startDate" max={view.today} defaultValue={one(query.startDate) ?? ""} required {...fieldA11y("startDate", error)} />
          </FormField>
          {tou ? (
            <>
              <FormField id="startPeak" label="Peak reading at start">
                <Input name="startPeak" inputMode="decimal" defaultValue={one(query.startPeak) ?? ""} required id="startPeak" />
              </FormField>
              <FormField id="startOffPeak" label="Off-peak reading at start">
                <Input name="startOffPeak" inputMode="decimal" defaultValue={one(query.startOffPeak) ?? ""} required id="startOffPeak" />
              </FormField>
            </>
          ) : (
            <FormField id="startTotal" label="Meter reading at start">
              <Input name="startTotal" inputMode="decimal" defaultValue={one(query.startTotal) ?? ""} required id="startTotal" />
            </FormField>
          )}
          <div className="sm:col-span-3">
            <Button type="submit">Use this start</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function CycleBody({ view, query }: { view: CycleView; query: Query }) {
  const id = view.connection.id;
  switch (view.state) {
    case "no_meter":
      return (
        <RefusalCard title="No active meter" reason="no_meter" actions={[{ href: `/connections/${id}/meter/replace`, label: "Add the new meter" }]}>
          <p>This connection has no meter in place, so there is no current cycle to estimate.</p>
        </RefusalCard>
      );
    case "needs_start":
      return <StartForm view={view} query={query} />;
    case "meter_changed":
      return (
        <>
          <CycleSummary view={view} />
          <RefusalCard title="The meter was replaced after the cycle start" reason="meter_changed" actions={[{ href: `/readings?connection=${id}`, label: "View readings" }]}>
            <p>
              The meter in place now was installed on {view.meter?.installedAt ? formatDate(view.meter.installedAt) : "an unknown date"}, after the cycle
              start on {formatDate(view.start.date)}. Each meter is estimated separately, using its own readings, so no estimate is shown for this cycle.
            </p>
          </RefusalCard>
        </>
      );
    case "needs_reading":
      return (
        <>
          <CycleSummary view={view} />
          <RefusalCard title="Record a reading" reason="needs_reading" actions={[{ href: `/readings?connection=${id}`, label: "Record a reading" }]}>
            <p>There is no confirmed reading on this meter after {formatDate(view.start.date)}. Record today’s reading to see usage so far.</p>
          </RefusalCard>
        </>
      );
    case "reading_conflict":
      return (
        <>
          <CycleSummary view={view} />
          <RefusalCard title="Your reading and your bill do not agree" reason="reading_conflict" actions={[{ href: `/readings?connection=${id}`, label: "Check readings" }]}>
            <p>
              Your latest reading ({formatDate(view.latest.date)}: {valuesText(view.latest.values)}) is lower than the cycle start (
              {valuesText(view.start.values)}), or a register is missing. One of them may have been typed or read differently. Check both; no estimate is
              shown until they agree.
            </p>
          </RefusalCard>
        </>
      );
    case "needs_next_date":
      return (
        <>
          <CycleSummary view={view} />
          <NextDateForm view={view} value={one(query.nextReadingDate) || view.suggestedNextReadingDate} error={view.error} />
        </>
      );
    case "estimate":
      return (
        <>
          <CycleSummary view={view} />
          <NextDateForm view={view} value={view.nextReadingDate} error={null} />
          <p className="text-sm text-muted-foreground" data-testid="estimate-scope">
            Estimate for the {formatDecimal(view.usage.totalUnits)} units used from {formatDate(view.start.date)} to {formatDate(view.usage.latest.date)},
            billed in {monthLabel(view.billingMonth)}. This is not a forecast: units used after your latest reading are not included, and more usage
            can move the bill into a higher slab.
          </p>
          {view.outcome.status === "estimated" ? (
            <EstimateResult outcome={view.outcome} synthetic={view.synthetic} />
          ) : (
            <EstimateRefusal reason={view.outcome.reason} message={view.outcome.message} connectionId={id} />
          )}
        </>
      );
  }
}

async function Estimate({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Query> }) {
  const [{ id }, query, user] = await Promise.all([params, searchParams, requireUser()]);
  const request: CycleRequest = {
    startDate: one(query.startDate),
    startTotal: one(query.startTotal),
    startPeak: one(query.startPeak),
    startOffPeak: one(query.startOffPeak),
    nextReadingDate: one(query.nextReadingDate),
  };
  const result = await getServices().estimates.currentCycle(user.id, id, request);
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
    <Link href={`/connections/${id}`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden="true" /> Connection
    </Link>
  );
}

export default function EstimatePage({ params, searchParams }: PageProps<"/connections/[id]/estimate">) {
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
