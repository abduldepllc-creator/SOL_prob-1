import { AlertTriangle, CalendarRange, ExternalLink, Info, ListX } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDecimal } from "@/domain/shared/decimal";
import { DERIVED_RULES, lastDay, type EstimateLine, type EstimateVersionRef, type EstimateOutcome, type UnavailableReason, type VersionEstimate } from "@/domain/tariffs/estimate";
import { formatDate } from "@/lib/utils/format";
import { formatRupees } from "@/lib/utils/money";

import { SyntheticBadge } from "./synthetic-banner";

type Estimated = Extract<EstimateOutcome, { status: "estimated" }>;

const UNIT_LABELS: Record<EstimateLine["unit"], string> = { kWh: "kWh", kW: "kW", month: "month" };

const RATE_CLASS_LABELS: Record<VersionEstimate["rateClass"], string> = {
  lifeline: "Lifeline rates",
  protected: "Protected rates",
  unprotected: "Unprotected rates",
  time_of_use: "Time-of-use rates",
};

function quantityText(l: EstimateLine) {
  const qty = l.unit === "month" ? (l.quantity === "1" ? "1 month" : `${formatDecimal(l.quantity)} months`) : `${formatDecimal(l.quantity)} ${UNIT_LABELS[l.unit]}`;
  const share = l.share ? ` × ${l.share.days}/${l.share.ofDays} days` : "";
  return `${qty} × Rs ${l.rate}${share}`;
}

function versionDates(v: EstimateVersionRef["version"]) {
  const to = v.effectiveTo ? `to ${formatDate(lastDay({ from: v.effectiveFrom, to: v.effectiveTo }))}` : "until replaced";
  const uncertain = v.effectiveFromUncertainUntil
    ? `. Exact start unknown: some day from ${formatDate(v.effectiveFrom)} to ${formatDate(lastDay({ from: v.effectiveFrom, to: v.effectiveFromUncertainUntil }))}`
    : "";
  return `In force from ${formatDate(v.effectiveFrom)} ${to}${uncertain}`;
}

const SHOWN_BECAUSE: Record<EstimateVersionRef["shownBecause"], string> = {
  in_force: "in force in this period",
  start_uncertain: "shown because its start date is uncertain",
};

/** The covered dates, when approved tariffs do not cover the whole period. */
function coveredText(outcome: Estimated): string | null {
  if (!outcome.coverage) return null;
  return outcome.coverage.covered.map((r) => `${formatDate(r.from)} – ${formatDate(lastDay(r))}`).join(", ");
}

export function EstimateResult({ outcome, synthetic }: { outcome: Estimated; synthetic: boolean }) {
  const covered = coveredText(outcome);
  return (
    <div className="space-y-4" data-testid="estimate-result">
      {outcome.multipleVersionsNote ? (
        <Callout icon={Info} tone="info" title="More than one tariff version">
          {outcome.multipleVersionsNote}
        </Callout>
      ) : null}
      {outcome.coverage ? (
        <Callout icon={CalendarRange} tone="warning" title={`Estimate for ${covered} only`}>
          No approved tariff covers{" "}
          {outcome.coverage.missing.map((m, i) => (
            <span key={m.from}>
              {i > 0 ? " and " : ""}
              {formatDate(m.from)} – {formatDate(lastDay(m))} ({m.days} days, about {formatDecimal(m.approxUnits)} units)
            </span>
          ))}
          . Old rates are not used for those days: they are left out and listed under “Not included”. The figures below are the covered{" "}
          {outcome.coverage.coveredDays} of {outcome.coverage.periodDays} days’ share.
        </Callout>
      ) : null}

      <div className={outcome.estimates.length > 1 ? "grid gap-4 lg:grid-cols-2" : "grid gap-4"}>
        {outcome.estimates.map((e) => (
          <VersionCard key={e.version.id} estimate={e} synthetic={synthetic} covered={covered} />
        ))}
      </div>

      <Card className="shadow-card" data-testid="not-included">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <ListX className="size-4" aria-hidden="true" /> Not included in this estimate
          </CardTitle>
          <CardDescription>These are not counted above. They are never shown as zero: your bill may include them.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y text-sm">
            {outcome.notIncluded.map((i) => (
              <li key={i.code} className="py-2">
                <p className="font-medium">{i.label}</p>
                <p className="text-muted-foreground">{i.reason}</p>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

function VersionCard({ estimate: e, synthetic, covered }: { estimate: VersionEstimate; synthetic: boolean; covered: string | null }) {
  const derived = e.derivedRules.filter((r) => r !== "rounding");
  const all: EstimateVersionRef[] = [e, ...e.sameAs];
  const codes = all.map((v) => v.version.code);
  const sources = all.map((v) => v.source).filter((src, i, list): src is NonNullable<typeof src> => src !== null && list.findIndex((x) => x?.id === src.id) === i);
  return (
    <Card className="shadow-card" data-testid="version-estimate">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base font-semibold">{e.sameAs.length ? `Tariffs ${codes.join(" and ")}` : `Tariff ${e.version.code}`}</CardTitle>
          {e.sameAs.length ? (
            <Badge variant="muted">Same result under {all.length} versions</Badge>
          ) : e.shownBecause === "start_uncertain" ? (
            <Badge variant="warning">Shown because the start date is uncertain</Badge>
          ) : (
            <Badge variant="muted">In force in this period</Badge>
          )}
          {synthetic ? <SyntheticBadge /> : null}
        </div>
        {e.sameAs.length ? (
          <div className="space-y-1 text-sm text-muted-foreground">
            <p data-testid="same-result-note">
              {codes.join(" and ")} give the same lines and the same total for this period, so they are shown as one estimate.
            </p>
            <ul className="list-disc pl-5">
              {all.map((v) => (
                <li key={v.version.id}>
                  {v.version.code}: {SHOWN_BECAUSE[v.shownBecause]}. {versionDates(v.version)}.
                </li>
              ))}
            </ul>
            <p>{RATE_CLASS_LABELS[e.rateClass]}.</p>
          </div>
        ) : (
          <CardDescription>
            {versionDates(e.version)}. {RATE_CLASS_LABELS[e.rateClass]}.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <p className="text-sm text-muted-foreground">
            Estimated charges before taxes{covered ? `, for ${covered} only` : ""}
          </p>
          <p className="numeric text-3xl font-bold" data-testid="charges-before-taxes">
            {e.atLeast ? <span className="text-base font-semibold text-muted-foreground">at least </span> : null}
            {formatRupees(e.chargesBeforeTaxesPaisa)}
          </p>
          <p className="text-[0.8125rem] text-muted-foreground">
            {formatDecimal(e.billedUnits)} units billed
            {e.carriedForwardUnits ? ` · ${formatDecimal(e.carriedForwardUnits)} units carried forward to the next bill` : ""}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm" aria-label={`Breakdown under ${e.version.code}`}>
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th scope="col" className="py-1.5 pr-2 font-medium">Charge</th>
                <th scope="col" className="py-1.5 pr-2 font-medium">Calculation</th>
                <th scope="col" className="py-1.5 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {e.lines.map((l, i) => (
                <tr key={i} className="border-b last:border-0 align-top">
                  <td className="py-2 pr-2">
                    {l.label}
                    {l.derived ? (
                      <Badge variant="outline" className="ml-1.5">
                        derived rule
                      </Badge>
                    ) : null}
                  </td>
                  <td className="numeric py-2 pr-2 text-muted-foreground">{quantityText(l)}</td>
                  <td className="numeric py-2 text-right">
                    {l.atLeast ? "at least " : ""}
                    {formatRupees(l.amountPaisa)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t font-semibold">
                <td className="py-2 pr-2" colSpan={2}>
                  Estimated charges before taxes
                </td>
                <td className="numeric py-2 text-right">{formatRupees(e.chargesBeforeTaxesPaisa)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {e.salesTax ? (
          <div className="flex items-baseline justify-between gap-3 rounded-lg border px-3 py-2 text-sm" data-testid="sales-tax-line">
            <span>
              {e.salesTax.label} ({formatDecimal(e.salesTax.ratePercent)}%)
              <span className="block text-xs text-muted-foreground">Separate from the figure above. Not a bill total.</span>
            </span>
            <span className="numeric font-medium">{formatRupees(e.salesTax.amountPaisa)}</span>
          </div>
        ) : null}

        {derived.length ? (
          <div className="space-y-1.5 text-[0.8125rem]">
            <p className="font-medium">Derived rules used (worked out from the sources, not stated in them)</p>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              {derived.map((r) => (
                <li key={r}>{DERIVED_RULES[r]}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {e.notes.length ? (
          <ul className="space-y-1.5 text-[0.8125rem]" data-testid="estimate-notes">
            {e.notes.map((n) => (
              <li key={n} className="flex gap-2">
                <Info className="mt-0.5 size-3.5 shrink-0 text-info" aria-hidden="true" />
                <span>{n}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {sources.map((source) => (
          <div key={source.id} className="rounded-lg bg-muted/60 px-3 py-2 text-[0.8125rem]" data-testid="estimate-source">
            <p>
              Source:{" "}
              <a href={source.url} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">
                {source.title}
                <ExternalLink className="ml-1 inline size-3" aria-hidden="true" />
              </a>
              {source.notificationNumber ? ` · ${source.notificationNumber}` : ""}
              {source.notificationDate ? `, ${formatDate(source.notificationDate)}` : ""}
            </p>
            <p className="text-muted-foreground">Rates last checked: {formatDate(source.checkedOn)}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function Callout({
  icon: Icon,
  tone,
  title,
  children,
}: {
  icon: typeof Info;
  tone: "info" | "warning";
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="note"
      className={
        tone === "warning"
          ? "flex gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm"
          : "flex gap-3 rounded-xl border border-info/25 bg-info-soft px-4 py-3 text-sm"
      }
    >
      <Icon className={tone === "warning" ? "mt-0.5 size-4 shrink-0 text-warning" : "mt-0.5 size-4 shrink-0 text-info"} aria-hidden="true" />
      <div className="space-y-0.5">
        <p className="font-semibold">{title}</p>
        <div className="text-pretty text-foreground/80">{children}</div>
      </div>
    </div>
  );
}

// --- Refusals ------------------------------------------------------------------------

interface Action {
  href: string;
  label: string;
}

const REFUSALS: Record<UnavailableReason, { title: string; whatToDo: string; actions: (connectionId: string) => Action[] }> = {
  invalid_input: {
    title: "These readings cannot be used",
    whatToDo: "Check the latest reading and the cycle start. Correct a reading from the readings page if it was typed wrongly.",
    actions: (id) => [{ href: `/readings?connection=${id}`, label: "Check readings" }],
  },
  not_residential: {
    title: "Estimates cover residential connections only",
    whatToDo: "If this connection is residential, change its tariff category to match your bill.",
    actions: (id) => [{ href: `/connections/${id}/edit`, label: "Edit connection" }],
  },
  net_metering: {
    title: "No estimate for net-metered connections",
    whatToDo: "Export credits are not modelled, so any figure would be misleading. If the connection is not net-metered, correct it.",
    actions: (id) => [{ href: `/connections/${id}/edit`, label: "Edit connection" }],
  },
  prepaid: {
    title: "No estimate for prepaid connections",
    whatToDo: "The billing rules for prepaid meters are not confirmed. If the connection is not prepaid, correct it.",
    actions: (id) => [{ href: `/connections/${id}/edit`, label: "Edit connection" }],
  },
  sanctioned_load_missing: {
    title: "Sanctioned load needed",
    whatToDo: "Add the sanctioned load (kW) printed on your bill. Fixed charges and the tariff depend on it.",
    actions: (id) => [{ href: `/connections/${id}/edit`, label: "Add sanctioned load" }],
  },
  needs_time_of_use_readings: {
    title: "Peak and off-peak readings needed",
    whatToDo:
      "Connections of 5 kW or more are billed on time-of-use rates. If your meter shows peak and off-peak registers, set the meter to time of use and record both. If the sanctioned load is wrong, correct it.",
    actions: (id) => [
      { href: `/connections/${id}/meter/correct`, label: "Correct meter settings" },
      { href: `/connections/${id}/edit`, label: "Edit connection" },
    ],
  },
  status_not_confirmed: {
    title: "Confirm your residential status",
    whatToDo: "Your bill shows whether you are lifeline, protected or unprotected. Confirm it on the connection to see an estimate.",
    actions: (id) => [{ href: `/connections/${id}/edit`, label: "Confirm status" }],
  },
  status_does_not_fit: {
    title: "Your status does not fit this usage",
    whatToDo: "Lifeline covers single-phase connections up to 1 kW using up to 100 units. Check the status and connection details on your bill.",
    actions: (id) => [{ href: `/connections/${id}/edit`, label: "Check connection" }],
  },
  no_approved_tariff: {
    title: "No approved rates for these dates yet",
    whatToDo: "Rates are added only after they are checked against the official notifications. You can see what is available on the Tariffs page.",
    actions: () => [{ href: "/tariffs", label: "View tariffs" }],
  },
  tariff_incomplete: {
    title: "The approved tariff is incomplete for this case",
    whatToDo: "A rate this estimate needs has not been approved. No figure is shown rather than a guess.",
    actions: () => [{ href: "/tariffs", label: "View tariffs" }],
  },
  meter_changed: {
    title: "The meter was replaced in this period",
    whatToDo: "Each meter is estimated separately, using its own readings. The cycle start belongs to the old meter.",
    actions: (id) => [{ href: `/readings?connection=${id}`, label: "View readings" }],
  },
  period_unknown: {
    title: "Reading dates needed",
    whatToDo: "Add your last bill with its reading date and present reading.",
    actions: (id) => [{ href: `/bills/new?connection=${id}`, label: "Add a bill" }],
  },
};

export function EstimateRefusal({ reason, message, connectionId }: { reason: UnavailableReason; message: string; connectionId: string }) {
  const r = REFUSALS[reason];
  return (
    <RefusalCard title={r.title} reason={reason} actions={r.actions(connectionId)}>
      <p>{message}</p>
      <p className="text-muted-foreground">{r.whatToDo}</p>
    </RefusalCard>
  );
}

export function RefusalCard({ title, reason, actions, children }: { title: string; reason: string; actions: Action[]; children: React.ReactNode }) {
  return (
    <Card className="shadow-card" data-testid="estimate-refusal" data-reason={reason}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          <AlertTriangle className="size-4 text-warning" aria-hidden="true" /> {title}
        </CardTitle>
        <CardDescription>No estimate is shown for this case.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {children}
        {actions.length ? (
          <div className="flex flex-wrap gap-2">
            {actions.map((a) => (
              <Button key={a.href} asChild variant="outline">
                <Link href={a.href}>{a.label}</Link>
              </Button>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
