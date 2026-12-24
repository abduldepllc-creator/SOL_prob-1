import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { OWNER_SETTINGS } from "@/config/owner-settings";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { BillFacts, Comparison, Finding, Investigation } from "@/domain/investigator/investigate";
import type { SplitPart } from "@/domain/investigator/split";
import { formatDecimal } from "@/domain/shared/decimal";
import { formatPaisa, toPaisa } from "@/domain/shared/money";
import { cn } from "@/lib/utils";
import { monthLabel } from "@/lib/utils/usage-format";

const LIMITS = OWNER_SETTINGS.investigator;

/** Plain-language labels for each part of the split, in the order they are worked out. */
export const PART_TEXT: Record<SplitPart, { label: string; explanation: string }> = {
  billing_days: { label: "Billing days", explanation: "More or fewer days on this bill, at the earlier bill's energy charge per day." },
  units: { label: "Units (use per day)", explanation: "Using more or less electricity per day, at the earlier bill's average price per unit." },
  slab_or_rate: { label: "Slab or rate change", explanation: "A different average price per unit: another slab, protected status, or a new tariff." },
  fixed_charges: { label: "Fixed charge", explanation: "The change in the fixed charge lines." },
  adjustments: { label: "Fuel and quarterly adjustments", explanation: "The change in the fuel price and quarterly adjustment lines." },
  taxes: { label: "Taxes", explanation: "The change in the tax lines." },
  other_charges: { label: "Other charges", explanation: "The change in other lines, such as a TV fee." },
  arrears_and_credits: { label: "Arrears and credits", explanation: "Amounts carried over from earlier bills, or credits. Not new electricity use." },
  not_explained: { label: "Not explained", explanation: "What the charges entered do not account for. Its reason is not guessed." },
};

const signed = (paisa: number) => `${paisa > 0 ? "+" : paisa < 0 ? "−" : ""}${formatPaisa(toPaisa(Math.abs(paisa)), { showPaisa: true })}`;
const units = (u: string | null) => (u === null ? "—" : formatDecimal(u));
const signedUnits = (u: string) => (u.startsWith("-") ? `−${formatDecimal(u.slice(1))}` : u === "0.00" ? "0" : `+${formatDecimal(u)}`);

export function BillPicker({ bills, selectedId, connectionId }: { bills: { id: string; billingMonth: string }[]; selectedId: string; connectionId: string }) {
  return (
    <nav aria-label="Choose a bill" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
      {bills.map((b) => (
        <Link
          key={b.id}
          href={`/investigator?connection=${connectionId}&bill=${b.id}`}
          aria-current={b.id === selectedId ? "page" : undefined}
          className={cn(
            "shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors",
            b.id === selectedId ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
          )}
        >
          {monthLabel(b.billingMonth)}
        </Link>
      ))}
    </nav>
  );
}

export function FindingList({ findings, testId }: { findings: Finding[]; testId: string }) {
  if (findings.length === 0) return null;
  const sorted = [...findings].sort((a, b) => (a.level === b.level ? 0 : a.level === "worth_checking" ? -1 : 1));
  return (
    <ul className="space-y-3" data-testid={testId}>
      {sorted.map((f, i) => (
        <li
          key={`${f.code}-${i}`}
          data-code={f.code}
          data-level={f.level}
          className={cn("rounded-xl border p-3.5", f.level === "worth_checking" ? "border-warning/40 bg-warning-soft/40" : "bg-card")}
        >
          <div className="flex items-start gap-2.5">
            {f.level === "worth_checking" ? (
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            ) : (
              <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
            )}
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold">
                {f.level === "worth_checking" ? <span className="sr-only">Worth checking: </span> : null}
                {f.title}
              </p>
              <p className="text-sm text-muted-foreground">{f.detail}</p>
              {f.nextStep ? (
                <p className="text-sm">
                  <span className="font-medium">Next step:</span> {f.nextStep}
                </p>
              ) : null}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function BillSummary({ investigation }: { investigation: Investigation }) {
  const b = investigation.bill;
  return (
    <Card className="shadow-card" data-testid="investigator-summary">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base font-semibold">Bill for {monthLabel(b.billingMonth)}</CardTitle>
          {investigation.worthChecking ? (
            <Badge variant="warning" data-testid="worth-checking">
              <AlertTriangle aria-hidden="true" /> Worth checking
            </Badge>
          ) : (
            <Badge variant="success" data-testid="nothing-to-check">
              <CheckCircle2 aria-hidden="true" /> Nothing worth checking found
            </Badge>
          )}
        </div>
        <CardDescription>A change is something to look at, not proof of a mistake.</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <Fact label="Amount payable" value={formatPaisa(toPaisa(b.amountPayablePaisa), { showPaisa: true })} />
          <Fact label="Units" value={units(b.units)} />
          <Fact label="Billing days" value={b.days === null ? "Not known" : String(b.days)} />
          <Fact label="Units per day" value={units(b.unitsPerDay)} />
        </dl>
      </CardContent>
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/50 p-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="numeric mt-0.5 font-semibold">{value}</dd>
    </div>
  );
}

function KeyNumbers({ c }: { c: Comparison }) {
  const row = (label: string, before: string, now: string, change: string) => (
    <tr className="border-t">
      <th scope="row" className="py-2 pr-2 text-left font-normal text-muted-foreground">
        {label}
      </th>
      <td className="numeric py-2 text-right">{before}</td>
      <td className="numeric py-2 text-right">{now}</td>
      <td className="numeric py-2 pl-2 text-right font-medium">{change}</td>
    </tr>
  );
  const days = (f: BillFacts) => (f.days === null ? "—" : String(f.days));
  return (
    <table className="w-full text-sm" data-testid="key-numbers">
      <caption className="sr-only">Key numbers, before and now</caption>
      <thead>
        <tr className="text-xs text-muted-foreground">
          <th scope="col" className="pb-1 text-left font-medium">
            <span className="sr-only">Item</span>
          </th>
          <th scope="col" className="pb-1 text-right font-medium">
            {monthLabel(c.base.billingMonth, true)}
          </th>
          <th scope="col" className="pb-1 text-right font-medium">
            {monthLabel(c.current.billingMonth, true)}
          </th>
          <th scope="col" className="pb-1 pl-2 text-right font-medium">
            Change
          </th>
        </tr>
      </thead>
      <tbody>
        {row("Units", units(c.base.units), units(c.current.units), c.unitsChange === null ? "—" : signedUnits(c.unitsChange))}
        {row("Billing days", days(c.base), days(c.current), c.daysChange === null ? "—" : `${c.daysChange > 0 ? "+" : c.daysChange < 0 ? "−" : ""}${Math.abs(c.daysChange)}`)}
        {row(
          "Units per day",
          units(c.base.unitsPerDay),
          units(c.current.unitsPerDay),
          c.unitsPerDayChangePercent === null ? "—" : `${c.unitsPerDayChangePercent > 0 ? "+" : c.unitsPerDayChangePercent < 0 ? "−" : ""}${Math.abs(c.unitsPerDayChangePercent)}%`,
        )}
        {row(
          "Amount payable",
          formatPaisa(toPaisa(c.base.amountPayablePaisa)),
          formatPaisa(toPaisa(c.current.amountPayablePaisa)),
          signed(c.money.totalChangePaisa).replace(/\.\d\d$/, ""),
        )}
      </tbody>
    </table>
  );
}

function MoneySplitTable({ c }: { c: Comparison }) {
  const m = c.money;
  return (
    <div className="space-y-3" data-testid="money-split" data-mode={m.mode}>
      {m.mode === "units_and_days_only" ? (
        <p className="rounded-lg border border-warning/40 bg-warning-soft/40 p-3 text-sm" data-testid="split-limited">
          {m.limit === "no_energy_line"
            ? "The charges are not entered on one or both bills, so the rupees cannot be split. Only the units and days are explained above. The whole change is shown as not explained."
            : "The units are missing on one bill (or were 0), so the rupees cannot be split. The whole change is shown as not explained."}
        </p>
      ) : null}
      <table className="w-full text-sm">
        <caption className="sr-only">Why the amount changed, in rupees. The parts add up exactly to the change.</caption>
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th scope="col" className="pb-1 text-left font-medium">
              Part
            </th>
            <th scope="col" className="pb-1 text-right font-medium">
              Change
            </th>
          </tr>
        </thead>
        <tbody>
          {m.parts.map((p) => (
            <tr key={p.part} className={cn("border-t align-top", p.part === "not_explained" && "bg-muted/40")} data-part={p.part} data-paisa={p.amountPaisa}>
              <th scope="row" className="py-2 pr-3 text-left font-normal">
                <span className="font-medium">{PART_TEXT[p.part].label}</span>
                <span className="block text-xs text-muted-foreground">
                  {p.part === "units" && m.daysIncludedInUnits ? "Includes any change in billing days (the days are not known). " : ""}
                  {PART_TEXT[p.part].explanation}
                </span>
              </th>
              <td className={cn("numeric py-2 text-right whitespace-nowrap", p.amountPaisa === 0 && "text-muted-foreground")}>{signed(p.amountPaisa)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 font-semibold">
            <th scope="row" className="py-2 text-left">
              Total change
            </th>
            <td className="numeric py-2 text-right whitespace-nowrap" data-testid="split-total" data-paisa={m.totalChangePaisa}>
              {signed(m.totalChangePaisa)}
            </td>
          </tr>
        </tfoot>
      </table>
      <p className="text-xs text-muted-foreground">The parts add up exactly to the total change, to the paisa.</p>
    </div>
  );
}

export function ComparisonSection({ c }: { c: Comparison }) {
  const title =
    c.kind === "previous" ? `Compared with the previous bill (${monthLabel(c.base.billingMonth)})` : `Compared with the same month last year (${monthLabel(c.base.billingMonth)})`;
  return (
    <Card className="shadow-card" data-testid={`comparison-${c.kind}`}>
      <CardHeader>
        <CardTitle className="text-base font-semibold">{title}</CardTitle>
        <CardDescription>Units are compared per day, so a longer bill is not mistaken for higher use.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <KeyNumbers c={c} />
        {c.unitsSplit ? (
          <p className="text-sm" data-testid="units-split">
            Of the {signedUnits(c.unitsSplit.change)} units, {signedUnits(c.unitsSplit.fromDays)} come from the different number of days and{" "}
            {signedUnits(c.unitsSplit.fromUse)} from using {c.unitsSplit.fromUse.startsWith("-") ? "less" : "more"} per day.
          </p>
        ) : null}
        <FindingList findings={c.findings} testId={`findings-${c.kind}`} />
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Why the amount changed</h3>
          <MoneySplitTable c={c} />
        </div>
      </CardContent>
    </Card>
  );
}

export function HowItWorks() {
  return (
    <details className="rounded-xl border bg-card p-4 text-sm" data-testid="investigator-method">
      <summary className="cursor-pointer font-semibold">How this is worked out</summary>
      <div className="mt-3 space-y-2 text-muted-foreground">
        <p>Billing days run from the reading date of the bill for the month before to this bill’s reading date. Without that bill, the days are not known.</p>
        <p>The change is split in this order, using only the two bills (no tariff rates):</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Billing days: the earlier bill’s energy charge per day, times the change in days.</li>
          <li>Units: this bill’s units at the earlier bill’s average price per unit, minus the earlier energy charge and step 1.</li>
          <li>Slab or rate change: the rest of the energy charge change.</li>
          <li>Fixed charge, fuel and quarterly adjustments, taxes, other charges, arrears and credits: the change in those lines.</li>
          <li>Not explained: what is left of the change in the amount payable. It is always shown.</li>
        </ol>
        <p>Each part is rounded to the paisa once; the later parts are differences, so everything adds up exactly. Changing the order would move rupees between parts.</p>
        <p>
          “Worth checking” uses the owner’s limits: units per day changed by {LIMITS.unitsPerDayChangePercent}% or more and by at least{" "}
          {LIMITS.minimumUnitsChange} units; billing days differ by {LIMITS.billingDaysDifference} or more; a reading is estimated or missing; the bill
          starts from a different reading than last month’s bill ended (not after a meter replacement, nor when last month’s bill is missing); or your
          own reading and the bill’s reading on the same date are more than {LIMITS.ownReadingDifferenceUnits} units apart. These are BijliWise
          settings, not official rules.
        </p>
      </div>
    </details>
  );
}
