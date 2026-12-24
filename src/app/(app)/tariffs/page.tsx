import { ExternalLink, Landmark } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState, PanelSkeleton } from "@/components/feedback/states";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDecimal } from "@/domain/shared/decimal";
import { lastDay } from "@/domain/tariffs/estimate";
import type { TariffCharge, TariffPeakPeriod, TariffRateClass, TariffSource } from "@/domain/tariffs/types";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/utils/format";
import { monthLabel } from "@/lib/utils/usage-format";
import { requireUser } from "@/modules/auth/server";
import { SyntheticBadge, SyntheticRatesBanner } from "@/modules/estimates/synthetic-banner";
import { getServices } from "@/services";
import type { TariffOverview } from "@/services/estimate-service";

export const metadata: Metadata = { title: "Tariffs" };

const CLASS_LABELS: Record<TariffRateClass, string> = {
  lifeline: "Lifeline",
  protected: "Protected",
  unprotected: "Unprotected",
  time_of_use: "Time of use",
};
const REGISTER_LABELS: Record<TariffCharge["register"], string> = { total: "", peak: "peak", off_peak: "off-peak", import: "import", export: "export" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function fixedText(c: TariffCharge) {
  switch (c.fixedChargeBasis) {
    case "none":
      return "—";
    case "per_connection_month":
      return `Rs ${c.fixedCharge} per month`;
    case "per_kw_sanctioned":
      return `Rs ${c.fixedCharge} per kW of sanctioned load`;
    case "per_kw_billing_demand":
      return `Rs ${c.fixedCharge} per kW of the higher of ${Number(c.billingDemandShare) * 100}% of sanctioned load or MDI`;
  }
}

function unitsText(c: TariffCharge) {
  if (c.rateClass === "time_of_use") return REGISTER_LABELS[c.register];
  return c.toUnits === null ? `above ${formatDecimal(String(Number(c.fromUnits) - 1))}` : `${formatDecimal(c.fromUnits)}–${formatDecimal(c.toUnits)}`;
}

function SourceLine({ source }: { source: TariffSource | null }) {
  if (!source) return <span className="text-muted-foreground">No source</span>;
  return (
    <span>
      <a href={source.url} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">
        {source.title}
        <ExternalLink className="ml-1 inline size-3" aria-hidden="true" />
      </a>
      {source.notificationNumber ? ` · ${source.notificationNumber}` : ""}
      {source.notificationDate ? `, ${formatDate(source.notificationDate)}` : ""}
      <span className="text-muted-foreground"> · checked {formatDate(source.checkedOn)}</span>
    </span>
  );
}

function PeakHours({ periods }: { periods: TariffPeakPeriod[] }) {
  if (!periods.length) return null;
  return (
    <div className="space-y-1 text-sm" data-testid="peak-hours">
      <p className="font-medium">Peak hours (time of use)</p>
      <ul className="text-muted-foreground">
        {periods.map((p) => (
          <li key={p.id}>
            {MONTHS[p.monthFrom - 1]}–{MONTHS[p.monthTo - 1]}: {p.startsAt}–{p.endsAt}
            {p.sourcePage ? ` (source page ${p.sourcePage})` : ""}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">Shown as printed in the source, for information only.</p>
    </div>
  );
}

const GROUP_LABELS: Record<string, string> = {
  lifeline: "lifeline consumers",
  prepaid: "prepaid consumers",
  ev_charging: "EV charging stations",
  incremental_package: "incremental package units",
};
const groups = (list: string[]) => list.map((g) => GROUP_LABELS[g] ?? g).join(", ");

function ProviderTariffs({ entry, synthetic }: { entry: TariffOverview["providers"][number]; synthetic: boolean }) {
  return (
    <section className="space-y-4" aria-labelledby={`p-${entry.provider.id}`}>
      <h2 id={`p-${entry.provider.id}`} className="text-lg font-semibold">
        {entry.provider.name} ({entry.provider.code})
      </h2>
      {entry.versions.length === 0 ? (
        <p className="text-sm text-muted-foreground">No approved residential tariff for this provider yet.</p>
      ) : null}
      {entry.versions.map((v) => {
        const classes = [...new Set(v.charges.map((c) => c.rateClass))];
        return (
          <Card key={v.id} className="shadow-card" data-testid="tariff-version">
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base font-semibold">Tariff {v.code}</CardTitle>
                {synthetic ? <SyntheticBadge /> : null}
                {v.effectiveFromBasis === "derived" ? <Badge variant="outline">start date derived</Badge> : null}
              </div>
              <CardDescription>
                From {formatDate(v.effectiveFrom)}
                {v.effectiveTo ? ` to ${formatDate(lastDay({ from: v.effectiveFrom, to: v.effectiveTo }))}` : ", until replaced"}
                {v.effectiveFromUncertainUntil
                  ? `. Exact start unknown: some day from ${formatDate(v.effectiveFrom)} to ${formatDate(lastDay({ from: v.effectiveFrom, to: v.effectiveFromUncertainUntil }))}.`
                  : "."}
              </CardDescription>
              <p className="text-[0.8125rem]">
                Source: <SourceLine source={v.source} />
              </p>
              {v.replacesVersionCode ? (
                <p className="text-[0.8125rem]" data-testid="tariff-replaces">
                  Replaces {v.replacesVersionCode}, which was withdrawn. Estimates for these dates use this version.
                </p>
              ) : null}
              {!synthetic && v.approvedBy ? (
                <p className="text-[0.8125rem] text-muted-foreground" data-testid="tariff-approval">
                  Rates {v.approvedBy}
                  {v.approvedAt ? ` (${formatDate(v.approvedAt.slice(0, 10))})` : ""}.
                </p>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                {classes.map((rc) => (
                  <div key={rc} className="overflow-x-auto">
                    <table className="w-full text-sm" aria-label={`${CLASS_LABELS[rc]} rates, ${v.code}`}>
                      <caption className="pb-1 text-left font-medium">{CLASS_LABELS[rc]}</caption>
                      <thead>
                        <tr className="border-b text-left text-xs text-muted-foreground">
                          <th scope="col" className="py-1 pr-2 font-medium">{rc === "time_of_use" ? "Register" : "Units a month"}</th>
                          <th scope="col" className="py-1 pr-2 text-right font-medium">Rs/kWh</th>
                          <th scope="col" className="py-1 font-medium">Fixed charge</th>
                        </tr>
                      </thead>
                      <tbody>
                        {v.charges
                          .filter((c) => c.rateClass === rc)
                          .map((c) => (
                            <tr key={c.id} className="border-b last:border-0">
                              <td className="numeric py-1 pr-2">{unitsText(c)}</td>
                              <td className="numeric py-1 pr-2 text-right">{c.energyRate}</td>
                              <td className="py-1 text-muted-foreground">{fixedText(c)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">
                Minimum monthly charge where no fixed charge applies: single phase {v.minimumChargeSinglePhase ? `Rs ${v.minimumChargeSinglePhase}` : "unavailable"},
                three phase {v.minimumChargeThreePhase ? `Rs ${v.minimumChargeThreePhase}` : "unavailable"}
                {!v.minimumChargeSinglePhase || !v.minimumChargeThreePhase ? " (not verified from an official copy, so estimates list it as not included)" : ""}.
              </p>
              <PeakHours periods={v.peakPeriods} />
            </CardContent>
          </Card>
        );
      })}
      {entry.adjustments.length ? (
        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-base font-semibold">Adjustments</CardTitle>
            <CardDescription>Per-unit amounts added for the billing months shown.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {entry.adjustments.map((a) => (
                <li key={a.id} className="space-y-0.5 py-2">
                  <p className="font-medium">
                    {a.code}: Rs {a.rate} per kWh, billed {monthLabel(a.billingMonthFrom)} to {monthLabel(a.billingMonthTo)}
                  </p>
                  {a.exemptions.length ? <p className="text-muted-foreground">Not charged to: {groups(a.exemptions)}</p> : null}
                  {a.unconfirmedExemptions.length ? (
                    <p className="text-muted-foreground" data-testid="adjustment-unconfirmed">
                      Unconfirmed for: {groups(a.unconfirmedExemptions)}. No official source says whether they pay it, so their estimates list it as not
                      included.
                    </p>
                  ) : null}
                  <p className="text-[0.8125rem]">
                    Source: <SourceLine source={a.source} />
                  </p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </section>
  );
}

async function Tariffs({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [user, query] = await Promise.all([requireUser(), searchParams]);
  const services = getServices();
  const [connections, options] = await Promise.all([services.connections.list(user.id), services.connections.getFormOptions()]);
  const requested = typeof query.provider === "string" ? query.provider : null;
  const providerIds = requested ? [requested] : connections.map((c) => c.provider?.id).filter((id): id is string => Boolean(id));
  const result = await services.estimates.tariffOverview(user.id, providerIds);
  if (!result.ok) throw new Error(result.error.message);
  const overview = result.value;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reference"
        title="Tariffs"
        description="Approved residential rates used for bill estimates, with their official sources. Read-only: nobody can change them from the app."
      />
      {overview.synthetic ? <SyntheticRatesBanner /> : null}
      <nav aria-label="Provider" className="flex flex-wrap gap-1.5 text-sm">
        <Link
          href="/tariffs"
          aria-current={requested === null ? "page" : undefined}
          className={cn("rounded-md border px-2.5 py-1", requested === null ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
        >
          My providers
        </Link>
        {options.providers.map((p) => (
          <Link
            key={p.id}
            href={`/tariffs?provider=${p.id}`}
            aria-current={requested === p.id ? "page" : undefined}
            className={cn("rounded-md border px-2.5 py-1", requested === p.id ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
          >
            {p.code}
          </Link>
        ))}
      </nav>
      {overview.providers.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="No provider selected"
          description="Add a connection, or pick a provider above, to see its approved tariffs."
        />
      ) : (
        overview.providers.map((entry) => <ProviderTariffs key={entry.provider.id} entry={entry} synthetic={overview.synthetic} />)
      )}
      {overview.taxRules.length ? (
        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-base font-semibold">Taxes, duties and fees</CardTitle>
            <CardDescription>How each appears with an estimate. Items not listed here are shown as “not included”.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {overview.taxRules.map((t) => (
                <li key={t.id} className="space-y-0.5 py-2">
                  <p className="font-medium">
                    {t.name}:{" "}
                    {t.treatment === "estimate" ? `estimated at ${formatDecimal(t.ratePercent ?? "0")}% of the charges shown` : t.treatment === "note_only" ? "a note only, no amount" : "not included"}
                  </p>
                  {t.excludedProviders.map((e) => (
                    <p key={e.providerId} className="text-muted-foreground">
                      Not applied for {options.providers.find((p) => p.id === e.providerId)?.code ?? "a provider"}: {e.reason}
                    </p>
                  ))}
                  <p className="text-[0.8125rem]">
                    Source: <SourceLine source={t.source} />
                  </p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

export default function TariffsPage({ searchParams }: PageProps<"/tariffs">) {
  return (
    <Suspense fallback={<PanelSkeleton lines={10} />}>
      <Tariffs searchParams={searchParams} />
    </Suspense>
  );
}
