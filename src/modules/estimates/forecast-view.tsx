import { AlertTriangle, Gauge, Info } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ForecastOutcome } from "@/domain/forecast/forecast";
import { formatDayKey } from "@/domain/shared/time";
import type { EstimateOutcome, VersionEstimate } from "@/domain/tariffs/estimate";
import { cn } from "@/lib/utils";
import { formatRupees } from "@/lib/utils/money";
import type { ConnectionView } from "@/services/connection-service";
import type { ScenarioCharges } from "@/services/estimate-service";

import { EstimateRefusal, EstimateResult } from "./estimate-view";
import { SyntheticBadge } from "./synthetic-banner";

type Forecast = Extract<ForecastOutcome, { status: "forecast" }>;
type Insufficient = Extract<ForecastOutcome, { status: "insufficient" }>;

const LEVEL: Record<Forecast["confidence"]["level"], { label: string; variant: "success" | "info" | "warning" }> = {
  high: { label: "High confidence", variant: "success" },
  medium: { label: "Medium confidence", variant: "info" },
  low: { label: "Low confidence", variant: "warning" },
};

const SCENARIO_LABELS = { low: "Low", likely: "Likely", high: "High" } as const;

const whole = (n: number) => n.toLocaleString("en-PK", { maximumFractionDigits: 0 });
const oneDecimal = (n: number) => n.toLocaleString("en-PK", { maximumFractionDigits: 1 });

/** Links to switch connection on a page that takes ?connection=. */
export function ConnectionNav({ connections, selectedId, basePath }: { connections: ConnectionView[]; selectedId: string; basePath: string }) {
  if (connections.length < 2) return null;
  return (
    <nav aria-label="Choose a connection" className="flex flex-wrap gap-2">
      {connections.map((c) => (
        <Link
          key={c.id}
          href={`${basePath}?connection=${c.id}`}
          aria-current={c.id === selectedId ? "page" : undefined}
          className={cn(
            "rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
            c.id === selectedId ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
          )}
        >
          {c.nickname}
        </Link>
      ))}
    </nav>
  );
}

export function ForecastInsufficient({ forecast, connectionId }: { forecast: Insufficient; connectionId: string }) {
  return (
    <Card className="shadow-card" data-testid="forecast-insufficient" data-reason={forecast.reason}>
      <CardHeader>
        <CardTitle className="text-base font-semibold">{forecast.reason === "no_reading" ? "No forecast yet: record a reading" : "Not enough data for a forecast yet"}</CardTitle>
        <CardDescription>{forecast.message}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>
          Reading needed: <strong data-testid="forecast-reading-needed">on or after {formatDayKey(forecast.readingNeededOn)}</strong>. With fewer days measured, the
          forecast would be too unreliable to show (see “How this forecast works”).
        </p>
        <Button asChild>
          <Link href={`/readings?connection=${connectionId}`}>
            <Gauge data-icon="inline-start" /> Record a reading
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}

export function ForecastUnits({ forecast }: { forecast: Forecast }) {
  const level = LEVEL[forecast.confidence.level];
  return (
    <Card className="shadow-card" data-testid="forecast-units">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base font-semibold">Units this cycle (forecast)</CardTitle>
          <Badge variant={level.variant} data-testid="forecast-confidence">
            {level.label}
          </Badge>
        </div>
        <CardDescription>
          {whole(forecast.unitsSoFar)} units used so far in {forecast.daysMeasured} days · {forecast.daysLeft} days left
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-3 gap-3 text-center">
          {(["low", "likely", "high"] as const).map((s) => (
            <div key={s} className={cn("rounded-lg border px-2 py-3", s === "likely" && "border-primary bg-primary/5")}>
              <dt className="text-xs text-muted-foreground">{SCENARIO_LABELS[s]}</dt>
              <dd className="numeric text-2xl font-bold" data-testid={`forecast-${s}`}>
                {whole(forecast[s])}
              </dd>
              <dd className="text-xs text-muted-foreground">units</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-1.5 text-sm">
          <p className="font-medium">{forecast.confidence.reason}</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground" data-testid="forecast-confidence-details">
            {forecast.confidence.details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <p className="text-muted-foreground">Likely: about {oneDecimal(forecast.likelyUnitsPerDay)} units a day for the days left.</p>
        </div>
      </CardContent>
    </Card>
  );
}

export function ForecastWarnings({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null;
  return (
    <div className="space-y-2" data-testid="forecast-warnings">
      {warnings.map((w) => (
        <div key={w} className="flex gap-2.5 rounded-lg border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          <span>{w}</span>
        </div>
      ))}
    </div>
  );
}

function versionName(e: VersionEstimate) {
  return [e, ...e.sameAs].map((v) => v.version.code).join(" and ");
}

function cell(outcome: EstimateOutcome, versionId: string) {
  if (outcome.status !== "estimated") return null;
  return outcome.estimates.find((e) => e.version.id === versionId || e.sameAs.some((s) => s.version.id === versionId)) ?? null;
}

export function ForecastCharges({ charges, synthetic, connectionId }: { charges: ScenarioCharges[]; synthetic: boolean; connectionId: string }) {
  const likely = charges.find((c) => c.scenario === "likely")!.outcome;
  if (likely.status === "unavailable") {
    if (likely.reason === "no_approved_tariff") {
      return (
        <Card className="shadow-card" data-testid="forecast-units-only">
          <CardHeader>
            <CardTitle className="text-base font-semibold">Units forecast only</CardTitle>
            <CardDescription>{likely.message} Charges are shown once a tariff covering these dates is approved.</CardDescription>
          </CardHeader>
        </Card>
      );
    }
    return <EstimateRefusal reason={likely.reason} message={likely.message} connectionId={connectionId} />;
  }
  return (
    <div className="space-y-4">
      <Card className="shadow-card" data-testid="forecast-charges">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base font-semibold">Estimated charges before taxes</CardTitle>
            {synthetic ? <SyntheticBadge /> : null}
          </div>
          <CardDescription>
            For each forecast figure, worked out separately with the same tariff rules: a higher slab can change the total sharply. Not a bill total; see
            “Not included” below.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm" aria-label="Estimated charges before taxes for each forecast figure">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th scope="col" className="py-1.5 pr-2 font-medium">
                  Tariff
                </th>
                {charges.map((c) => (
                  <th key={c.scenario} scope="col" className="py-1.5 pr-2 text-right font-medium">
                    {SCENARIO_LABELS[c.scenario]} · {whole(c.totalUnits)} units
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {likely.estimates.map((e) => (
                <tr key={e.version.id} className="border-b last:border-0">
                  <th scope="row" className="py-2 pr-2 text-left font-medium">
                    {versionName(e)}
                  </th>
                  {charges.map((c) => {
                    const x = cell(c.outcome, e.version.id);
                    return (
                      <td key={c.scenario} className="numeric py-2 pr-2 text-right" data-testid={`forecast-charge-${c.scenario}`}>
                        {x ? `${x.atLeast ? "at least " : ""}${formatRupees(x.chargesBeforeTaxesPaisa)}` : "—"}
                        {x?.salesTax ? <span className="block text-xs text-muted-foreground">+ sales tax {formatRupees(x.salesTax.amountPaisa)}, separate</span> : null}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <section aria-labelledby="likely-breakdown" className="space-y-3">
        <h2 id="likely-breakdown" className="text-base font-semibold">
          Breakdown of the likely figure ({whole(charges[1].totalUnits)} units)
        </h2>
        <EstimateResult outcome={likely} synthetic={synthetic} />
      </section>
    </div>
  );
}

/** Plain description of the method and what the backtest does and does not show. */
export function ForecastMethod() {
  return (
    <Card className="shadow-card" data-testid="forecast-method">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          <Info className="size-4" aria-hidden="true" /> How this forecast works
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm text-muted-foreground">
        <p>
          Units first: your units so far, plus the days left times a daily figure. That daily figure mixes this cycle’s usage so far with the two months
          before the cycle and the same dates last year, where you have them. The low and high figures use the lowest and highest of these, with a margin
          of about a third.
        </p>
        <p>
          A forecast needs at least 7 days of this cycle, or 3 days when earlier usage is recorded. Charges come from the same approved tariff rules as
          the bill estimate, for each figure separately.
        </p>
        <p>
          Checked on <strong>synthetic households only</strong> (made-up usage): the likely figure was off by about 14% of a cycle’s units on average,
          and about 8 in 10 cycles ended inside the low–high range. This does not prove accuracy for real homes.
        </p>
      </CardContent>
    </Card>
  );
}
