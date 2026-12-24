import type { MeterType, MeteringMode, ResidentialStatus } from "@/domain/connections/types";
import type { TariffSector } from "@/domain/providers/types";
import { formatPaisa, toPaisa } from "@/domain/shared/money";
import { addDays, daysBetween, firstOfMonth, formatDayKey, isDateKey, isMonthKey, type DateKey, type MonthKey } from "@/domain/shared/time";

import {
  add,
  compare,
  format,
  max,
  min,
  mul,
  mulDivRound,
  mustScaled,
  roundTo,
  scaled,
  sub,
  toPaisaRounded,
  ZERO,
  type Scaled,
} from "./arithmetic";
import type {
  TariffAdjustment,
  TariffAdjustmentExemption,
  TariffAdjustmentKind,
  TariffCharge,
  TariffData,
  TariffRateClass,
  TariffSlabMethod,
  TariffSource,
  TariffVersion,
  TaxRule,
} from "./types";

/**
 * Bill estimate engine (pure). Phase 3.
 *
 * Gives "Estimated charges before taxes" for one meter over one reading
 * period, under every APPROVED tariff version in force during that period.
 * It refuses — returns "unavailable" with a reason — whenever a rule needed
 * for the case has not been confirmed. It never fills a gap with a guess:
 * items it cannot calculate are listed as "not included", never as zero.
 *
 * Rules marked "derived" are worked out from the sources rather than stated
 * in them; they are returned with the estimate so the UI can say so.
 */

export interface EstimateInput {
  providerId: string;
  category: { id: string; sector: TariffSector };
  connection: {
    meterType: MeterType;
    sanctionedLoadKw: string | null;
    /** Confirmed by the user from their bill. */
    residentialStatus: ResidentialStatus | null;
    isPrepaid: boolean;
    hasNetMetering: boolean;
  };
  meteringMode: MeteringMode;
  /** Reading dates of one meter: previous reading (start) and current reading (end). */
  period: { start: DateKey; end: DateKey };
  /** Billing month the period is billed in (adjustments are set by billing month). */
  billingMonth: MonthKey;
  /** Units consumed in the period, after the meter multiplier. */
  units: { kind: "total"; total: string } | { kind: "time_of_use"; peak: string; offPeak: string };
  /** MDI printed on the bill (kW), for time-of-use fixed charges. */
  mdiKw: string | null;
}

export type DerivedRuleCode =
  | "whole_slab_unprotected"
  | "fixed_charge_slab_by_total"
  | "minimum_charge_as_floor"
  | "long_period_proration"
  | "rounding"
  | "effective_date_derived"
  | "protected_above_limit"
  | "partial_coverage";

export const DERIVED_RULES: Record<DerivedRuleCode, string> = {
  whole_slab_unprotected:
    "Unprotected: all units are charged at the rate of the slab the total falls in. Worked out from the tariff note that only protected consumers get the previous-slab benefit, and the Consumer Service Manual example.",
  fixed_charge_slab_by_total: "The fixed charge of the slab the month's total falls in is used. The schedule does not say which slab's fixed charge applies.",
  minimum_charge_as_floor: "Where no fixed charge applies, the minimum monthly charge is used as a floor on the energy charge.",
  long_period_proration:
    "The reading period is longer than the billing month. As the tariff terms say, units are pro-rated to the days of that calendar month to pick the slab; the rest is shown as carried forward to the next bill.",
  rounding: "No rounding rule was found. Units and kW are used exactly; each line is rounded to the nearest paisa.",
  effective_date_derived: "The start date of this tariff version is worked out from the notification, not printed in it.",
  protected_above_limit:
    "Your status is protected, but this period's units are above 200. The tariff terms define protected consumers as using up to 200 units a month, so this estimate uses unprotected rates. Your bill may differ.",
  partial_coverage:
    "No approved tariff covers part of this period. Each line is the covered days' share of a full-period estimate: the slab comes from the whole period's units, and energy, fixed charge and adjustments are reduced by days.",
};

export type UnavailableReason =
  | "invalid_input"
  | "not_residential"
  | "net_metering"
  | "prepaid"
  | "sanctioned_load_missing"
  | "needs_time_of_use_readings"
  | "status_not_confirmed"
  | "status_does_not_fit"
  | "no_approved_tariff"
  | "tariff_incomplete"
  /** Set by the service: the period spans a meter replacement (each meter is estimated separately). */
  | "meter_changed"
  /** Set by the service: the period's start or end reading date is not known. */
  | "period_unknown";

export interface EstimateLine {
  kind: "energy" | "fixed" | "minimum" | "adjustment";
  label: string;
  /** Units (kWh), kW or 1 (per month). */
  quantity: string;
  unit: "kWh" | "kW" | "month";
  /** Rs per unit. */
  rate: string;
  amountPaisa: number;
  /** True when the real charge can only be higher (ToU fixed charge without MDI). */
  atLeast?: boolean;
  derived?: DerivedRuleCode;
  /** Set when only part of the period is covered: amount = quantity × rate × days / ofDays. */
  share?: { days: number; ofDays: number };
}

export interface NotIncludedItem {
  code: string;
  label: string;
  reason: string;
}

/** Half-open day range [from, to). */
export interface DateRange {
  from: DateKey;
  to: DateKey;
}

export interface Coverage {
  periodDays: number;
  coveredDays: number;
  covered: DateRange[];
  /** Days no approved tariff covers, with the period's units shared out by days. */
  missing: (DateRange & { days: number; approxUnits: string })[];
}

export interface UncertainStart {
  versionCode: string;
  /** The version started on a day in [from, until). */
  from: DateKey;
  until: DateKey;
  previousVersionCode: string | null;
}

export interface EstimateVersionRef {
  version: { id: string; code: string; effectiveFrom: DateKey; effectiveTo: DateKey | null; effectiveFromUncertainUntil: DateKey | null };
  /** in_force: the version is in force on days of the period; start_uncertain: shown because a start date is unknown. */
  shownBecause: "in_force" | "start_uncertain";
  source: TariffSource | null;
}

export interface VersionEstimate extends EstimateVersionRef {
  /**
   * Other versions that give exactly the same lines, total and sales tax for
   * this period. They are shown as one estimate with a note naming every
   * version; versions that differ always get their own estimate.
   */
  sameAs: EstimateVersionRef[];
  /** Rate class the lines use (protected above 200 units uses unprotected). */
  rateClass: TariffRateClass;
  lines: EstimateLine[];
  /** "Estimated charges before taxes": the sum of the lines. */
  chargesBeforeTaxesPaisa: number;
  /** True when any line is a lower bound: show the total as "at least". */
  atLeast: boolean;
  /** Estimated sales tax on the charges shown, as a separate line; null when not estimated. */
  salesTax: { label: string; ratePercent: string; amountPaisa: number; source: TariffSource | null } | null;
  billedUnits: string;
  /** Units pro-rated out of this bill (long period), expected on the next bill. */
  carriedForwardUnits: string | null;
  derivedRules: DerivedRuleCode[];
  /** Neutral notes, e.g. the income tax note near its threshold. */
  notes: string[];
}

export type EstimateOutcome =
  | {
      status: "estimated";
      estimates: VersionEstimate[];
      /** Shown under the estimate. Never shown as zero. */
      notIncluded: NotIncludedItem[];
      /** Present when the period falls under more than one tariff version. */
      multipleVersionsNote: string | null;
      /** Null when approved tariffs cover every day of the period. */
      coverage: Coverage | null;
      uncertainStarts: UncertainStart[];
    }
  | { status: "unavailable"; reason: UnavailableReason; message: string };

type Unavailable = Extract<EstimateOutcome, { status: "unavailable" }>;

const UNITS_SCALE = 2;
const CSM_DAYS = 30;

/** Items an estimate never includes unless an approved rule says how to calculate them. */
const ALWAYS_LISTED: NotIncludedItem[] = [
  { code: "SALES_TAX", label: "Sales tax", reason: "Not included: no approved rule." },
  { code: "ELECTRICITY_DUTY", label: "Electricity duty", reason: "Not included: whether and how it is charged is unconfirmed." },
  { code: "PTV_FEE", label: "PTV fee", reason: "Not included: whether it is charged is unconfirmed." },
  { code: "DEBT_SERVICE_SURCHARGE", label: "Debt service surcharge", reason: "Not included: rate and notification unconfirmed." },
  { code: "FURTHER_TAX", label: "Further tax", reason: "Not included: unconfirmed." },
  { code: "INCOME_TAX", label: "Income tax (withholding)", reason: "Not included: it depends on the full bill amount." },
  { code: "ARREARS_AND_OTHER", label: "Arrears, late payment surcharge and other charges", reason: "Not included: they depend on your account." },
];

/**
 * Items listed only for one provider. Karachi's municipal charge (MUCT) is
 * collected on K-Electric bills for KMC; its amount is not calculated (rates
 * not approved; source: K-Electric FAQs, recorded in docs/tariff-review-2026.md).
 */
const K_ELECTRIC_PROVIDER_ID = "b1000000-0000-4000-8000-000000000002";
const PROVIDER_LISTED: Record<string, NotIncludedItem[]> = {
  [K_ELECTRIC_PROVIDER_ID]: [
    {
      code: "MUCT",
      label: "Karachi municipal charge (MUCT)",
      reason:
        "Not included: a monthly charge collected for the Karachi Metropolitan Corporation, set by units used. Homes in cantonment areas (and outside KMC, e.g. Hub, Uthal, Gharo) do not pay it.",
    },
  ],
};

const ADJUSTMENT_LABELS: Record<TariffAdjustmentKind, string> = {
  fuel_charges_adjustment: "Fuel charges adjustment",
  quarterly_adjustment: "Quarterly tariff adjustment",
};

const unavailable = (reason: UnavailableReason, message: string): Unavailable => ({ status: "unavailable", reason, message });

function daysInMonth(month: MonthKey): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function parseUnits(value: string): Scaled | null {
  const u = scaled(value);
  return u && u.v >= 0n && u.s <= UNITS_SCALE ? u : null;
}

const int = (n: number): Scaled => ({ v: BigInt(n), s: 0 });

/** Half-open ranges [aFrom, aTo) and [bFrom, bTo) share a day (null aTo = open-ended). */
function intersects(aFrom: DateKey, aTo: DateKey | null, bFrom: DateKey, bTo: DateKey): boolean {
  return aFrom < bTo && (aTo === null || aTo > bFrom);
}

/** Last day of a half-open range, for display. */
export function lastDay(range: DateRange): DateKey {
  return addDays(range.to, -1);
}

interface Candidate {
  version: TariffVersion;
  shownBecause: VersionEstimate["shownBecause"];
}

/**
 * Versions to estimate under. Reading days are [start, end): the end reading
 * is taken on the end date. A version whose start date is uncertain also
 * brings in the version that ended on its earliest possible start, whenever
 * the period's days or its billing month touch the uncertain window.
 */
function candidatesFor(all: TariffVersion[], input: EstimateInput): { candidates: Candidate[]; uncertainStarts: UncertainStart[] } {
  const { start, end } = input.period;
  const billingDay = firstOfMonth(input.billingMonth);
  const chosen = new Map<string, Candidate>();
  for (const version of all) {
    if (intersects(version.effectiveFrom, version.effectiveTo, start, end)) chosen.set(version.id, { version, shownBecause: "in_force" });
  }
  const uncertainStarts: UncertainStart[] = [];
  for (const version of all) {
    const until = version.effectiveFromUncertainUntil;
    if (!until) continue;
    const touches = intersects(version.effectiveFrom, until, start, end) || (version.effectiveFrom <= billingDay && billingDay < until);
    if (!touches) continue;
    const previous = all.find((p) => p.effectiveTo === version.effectiveFrom) ?? null;
    for (const v of [version, previous]) {
      if (v && !chosen.has(v.id)) chosen.set(v.id, { version: v, shownBecause: "start_uncertain" });
    }
    uncertainStarts.push({ versionCode: version.code, from: version.effectiveFrom, until, previousVersionCode: previous?.code ?? null });
  }
  const candidates = [...chosen.values()].sort((a, b) => a.version.effectiveFrom.localeCompare(b.version.effectiveFrom));
  return { candidates, uncertainStarts };
}

/** Which days of [start, end) approved versions cover. */
function coverageFor(all: TariffVersion[], start: DateKey, end: DateKey, rawTotal: Scaled): Coverage {
  const periodDays = daysBetween(start, end);
  const clipped = all
    .map((v) => ({ from: v.effectiveFrom > start ? v.effectiveFrom : start, to: v.effectiveTo === null || v.effectiveTo > end ? end : v.effectiveTo }))
    .filter((r) => r.from < r.to)
    .sort((a, b) => a.from.localeCompare(b.from));
  const covered: DateRange[] = [];
  for (const r of clipped) {
    const last = covered.at(-1);
    if (last && r.from <= last.to) last.to = r.to > last.to ? r.to : last.to;
    else covered.push({ ...r });
  }
  const missing: Coverage["missing"] = [];
  let cursor = start;
  for (const r of [...covered, { from: end, to: end }]) {
    if (cursor < r.from) {
      const days = daysBetween(cursor, r.from);
      missing.push({ from: cursor, to: r.from, days, approxUnits: format(mulDivRound(rawTotal, int(days), int(periodDays), 0)) });
    }
    if (r.to > cursor) cursor = r.to;
  }
  const coveredDays = covered.reduce((n, r) => n + daysBetween(r.from, r.to), 0);
  return { periodDays, coveredDays, covered, missing };
}

/** Slab rows of one class and register, sorted, checked to be contiguous and open-ended. */
function slabs(version: TariffVersion, rateClass: TariffRateClass, register: TariffCharge["register"]): TariffCharge[] | null {
  const rows = version.charges
    .filter((c) => c.rateClass === rateClass && c.register === register)
    .sort((a, b) => compare(mustScaled(a.fromUnits), mustScaled(b.fromUnits)));
  if (rows.length === 0) return null;
  if (new Set(rows.map((r) => r.slabMethod)).size !== 1) return null;
  if (compare(mustScaled(rows[0].fromUnits), mustScaled("1")) > 0) return null;
  for (let i = 1; i < rows.length; i++) {
    const prevTo = rows[i - 1].toUnits;
    if (prevTo === null) return null;
    // The next slab must start no later than one unit after the previous one ends, and not before it.
    const from = mustScaled(rows[i].fromUnits);
    if (compare(from, mustScaled(prevTo)) <= 0 || compare(from, add(mustScaled(prevTo), mustScaled("1"))) > 0) return null;
  }
  return rows;
}

/** The slab row the total falls in (first row whose upper limit is not below the total). */
function slabFor(rows: TariffCharge[], units: Scaled): TariffCharge | null {
  return rows.find((r) => r.toUnits === null || compare(units, mustScaled(r.toUnits)) <= 0) ?? null;
}

function line(
  kind: EstimateLine["kind"],
  label: string,
  quantity: Scaled,
  unit: EstimateLine["unit"],
  rate: string,
  extra: Pick<EstimateLine, "atLeast" | "derived"> = {},
): EstimateLine {
  return {
    kind,
    label,
    quantity: format(quantity),
    unit,
    rate,
    amountPaisa: toPaisaRounded(mul(quantity, mustScaled(rate))),
    ...extra,
  };
}

function energyLines(rows: TariffCharge[], units: Scaled, label: string): EstimateLine[] | null {
  if (rows[0].slabMethod === "whole_slab") {
    const row = slabFor(rows, units);
    if (!row) return null;
    return [line("energy", `${label} (${slabLabel(row)})`, units, "kWh", row.energyRate)];
  }
  // Telescopic: each block of units at its own slab rate.
  const out: EstimateLine[] = [];
  let lower = ZERO;
  for (const row of rows) {
    if (compare(units, lower) <= 0) break;
    const upper = row.toUnits === null ? units : min(units, mustScaled(row.toUnits));
    const block = sub(upper, lower);
    if (block.v > 0n) out.push(line("energy", `${label} (${slabLabel(row)})`, block, "kWh", row.energyRate));
    if (row.toUnits === null) break;
    lower = mustScaled(row.toUnits);
  }
  if (rowExceeds(rows, units)) return null;
  return out;
}

function rowExceeds(rows: TariffCharge[], units: Scaled): boolean {
  const last = rows.at(-1)!;
  return last.toUnits !== null && compare(units, mustScaled(last.toUnits)) > 0;
}

function slabLabel(row: TariffCharge): string {
  const from = format(mustScaled(row.fromUnits));
  return row.toUnits === null ? `above ${format(sub(mustScaled(from), mustScaled("1")))} units` : `${from}–${format(mustScaled(row.toUnits))} units`;
}

function sourceOf(data: TariffData, id: string | null): TariffSource | null {
  return id ? (data.sources.find((s) => s.id === id) ?? null) : null;
}

function taxRuleInForce(rule: TaxRule, month: MonthKey): boolean {
  const day = firstOfMonth(month);
  return rule.status === "approved" && rule.effectiveFrom <= day && (rule.effectiveTo === null || rule.effectiveTo > day);
}

function adjustmentApplies(a: TariffAdjustment, providerId: string, month: MonthKey): boolean {
  return a.status === "approved" && a.providerIds.includes(providerId) && a.billingMonthFrom <= month && month <= a.billingMonthTo;
}

/** The exemption groups a connection belongs to (lifeline counts only for a non-time-of-use estimate). */
function exemptionGroups(connection: Pick<EstimateInput["connection"], "residentialStatus" | "isPrepaid">, tou: boolean): TariffAdjustmentExemption[] {
  const groups: TariffAdjustmentExemption[] = [];
  if (!tou && connection.residentialStatus === "lifeline") groups.push("lifeline");
  if (connection.isPrepaid) groups.push("prepaid");
  return groups;
}

/**
 * Whether an adjustment is charged to this connection: "exempt" when the
 * source exempts one of its groups, "unconfirmed" when no official source
 * settles it for one of its groups (listed as not included, never charged and
 * never shown as zero), otherwise "charged".
 */
export function adjustmentTreatment(
  a: Pick<TariffAdjustment, "exemptions" | "unconfirmedExemptions">,
  connection: Pick<EstimateInput["connection"], "residentialStatus" | "isPrepaid">,
  tou: boolean,
): { treatment: "charged" | "exempt" | "unconfirmed"; group: TariffAdjustmentExemption | null } {
  const groups = exemptionGroups(connection, tou);
  const exempt = groups.find((g) => a.exemptions.includes(g));
  if (exempt) return { treatment: "exempt", group: exempt };
  const unconfirmed = groups.find((g) => a.unconfirmedExemptions.includes(g));
  if (unconfirmed) return { treatment: "unconfirmed", group: unconfirmed };
  return { treatment: "charged", group: null };
}

const GROUP_LABELS: Record<TariffAdjustmentExemption, string> = {
  lifeline: "lifeline consumers",
  prepaid: "prepaid consumers",
  ev_charging: "EV charging stations",
  incremental_package: "incremental package units",
};

const rupees = (paisa: number) => formatPaisa(toPaisa(paisa), { showPaisa: true });

/** Units billed in the period: total, or peak and off-peak. */
interface Billed {
  total: Scaled | null;
  peak: Scaled | null;
  offPeak: Scaled | null;
  sum: Scaled;
}

interface Context {
  data: TariffData;
  input: EstimateInput;
  load: Scaled;
  tou: boolean;
  long: boolean;
  /** Null when approved tariffs cover the whole period. */
  share: { days: number; ofDays: number } | null;
  /** Items a version could not calculate (listed as not included), by code. */
  extraNotIncluded: Map<string, NotIncludedItem>;
}

/** One version's estimate for the given billed units. */
function estimateVersion(ctx: Context, candidate: Candidate, billed: Billed, carried: Scaled | null): VersionEstimate | Unavailable {
  const { data, input, load, tou, share } = ctx;
  const c = input.connection;
  const version = candidate.version;
  const derived = new Set<DerivedRuleCode>(["rounding"]);
  if (ctx.long) derived.add("long_period_proration");
  if (version.effectiveFromBasis === "derived") derived.add("effective_date_derived");
  let lines: EstimateLine[] = [];
  let fixedRow: TariffCharge | null = null;
  let rateClass: TariffRateClass = tou ? "time_of_use" : (c.residentialStatus as TariffRateClass);
  const notes: string[] = [];

  if (billed.total) {
    // Protected covers up to 200 units a month (Annex-V A-1); above that, unprotected rates (derived rule).
    if (rateClass === "protected" && compare(billed.total, mustScaled("200")) > 0) {
      rateClass = "unprotected";
      derived.add("protected_above_limit");
      notes.push(DERIVED_RULES.protected_above_limit);
    }
    const rows = slabs(version, rateClass, "total");
    if (!rows) return unavailable("tariff_incomplete", `The approved tariff ${version.code} has no usable slabs for this status.`);
    const energy = energyLines(rows, billed.total, "Energy");
    if (!energy) return unavailable("tariff_incomplete", `The approved tariff ${version.code} does not cover this many units.`);
    lines.push(...energy);
    if (rateClass === "unprotected" && rows[0].slabMethod === "whole_slab") derived.add("whole_slab_unprotected");
    fixedRow = slabFor(rows, billed.total);
    if (fixedRow && fixedRow.fixedChargeBasis !== "none" && rows.some((r) => r.fixedChargeBasis !== fixedRow!.fixedChargeBasis || r.fixedCharge !== fixedRow!.fixedCharge)) {
      derived.add("fixed_charge_slab_by_total");
    }
  } else {
    for (const [register, units, label] of [
      ["peak", billed.peak!, "Energy, peak"],
      ["off_peak", billed.offPeak!, "Energy, off-peak"],
    ] as const) {
      const rows = slabs(version, "time_of_use", register);
      if (!rows) return unavailable("tariff_incomplete", `The approved tariff ${version.code} has no ${label.toLowerCase()} rate.`);
      const energy = energyLines(rows, units, label);
      if (!energy) return unavailable("tariff_incomplete", `The approved tariff ${version.code} does not cover these units.`);
      lines.push(...energy);
    }
    const withFixed = version.charges.filter((r) => r.rateClass === "time_of_use" && r.fixedChargeBasis !== "none");
    if (withFixed.length > 1) return unavailable("tariff_incomplete", `The approved tariff ${version.code} has more than one time-of-use fixed charge.`);
    fixedRow = withFixed[0] ?? null;
  }

  // Fixed charge, or the minimum charge where none applies.
  if (fixedRow && fixedRow.fixedChargeBasis !== "none" && fixedRow.fixedCharge !== null) {
    const derivedFixed = derived.has("fixed_charge_slab_by_total") ? ("fixed_charge_slab_by_total" as const) : undefined;
    switch (fixedRow.fixedChargeBasis) {
      case "per_connection_month":
        lines.push(line("fixed", "Fixed charge", mustScaled("1"), "month", fixedRow.fixedCharge, { derived: derivedFixed }));
        break;
      case "per_kw_sanctioned":
        lines.push(line("fixed", "Fixed charge (sanctioned load)", load, "kW", fixedRow.fixedCharge, { derived: derivedFixed }));
        break;
      case "per_kw_billing_demand": {
        if (!fixedRow.billingDemandShare) return unavailable("tariff_incomplete", `The approved tariff ${version.code} has no billing-demand share.`);
        const demandShare = mul(load, mustScaled(fixedRow.billingDemandShare));
        const mdi = input.mdiKw === null ? null : scaled(input.mdiKw);
        if (input.mdiKw !== null && (mdi === null || mdi.v < 0n)) return unavailable("invalid_input", "The MDI is not valid.");
        const kw = mdi === null ? demandShare : max(demandShare, mdi);
        lines.push(
          line("fixed", mdi === null ? "Fixed charge (at least: MDI not given)" : "Fixed charge (billing demand)", roundTo(kw, 6), "kW", fixedRow.fixedCharge, {
            atLeast: mdi === null,
          }),
        );
        break;
      }
    }
  } else if (!tou) {
    // "Under tariff A-1, there shall be minimum monthly customer charge ... For consumers where monthly
    // Fixed charges are applicable, no minimum charges shall be applicable" — lifeline included.
    const minimum = c.meterType === "single_phase" ? version.minimumChargeSinglePhase : version.minimumChargeThreePhase;
    const energyPaisa = lines.reduce((s, l) => s + l.amountPaisa, 0);
    const minimumPaisa = minimum === null ? null : toPaisaRounded(mustScaled(minimum));
    if (minimumPaisa === null) {
      ctx.extraNotIncluded.set("MINIMUM_CHARGE", {
        code: "MINIMUM_CHARGE",
        label: "Minimum monthly charge",
        reason: `Not included: its amount under ${version.code} could not be verified from an official copy. It applies only where no fixed charge applies, when the energy charge is below it.`,
      });
    } else if (energyPaisa < minimumPaisa) {
      derived.add("minimum_charge_as_floor");
      lines.push({
        kind: "minimum",
        label: "Minimum monthly charge (top-up)",
        quantity: "1",
        unit: "month",
        rate: format(roundTo(mustScaled(minimum!), 2)),
        amountPaisa: minimumPaisa - energyPaisa,
        derived: "minimum_charge_as_floor",
      });
    }
  }

  // Adjustments by billing month.
  for (const kind of Object.keys(ADJUSTMENT_LABELS) as TariffAdjustmentKind[]) {
    const applicable = data.adjustments.filter((a) => a.kind === kind && adjustmentApplies(a, input.providerId, input.billingMonth));
    for (const a of applicable) {
      const { treatment, group } = adjustmentTreatment(a, c, tou);
      if (treatment === "charged") lines.push(line("adjustment", `${ADJUSTMENT_LABELS[kind]} (${a.code})`, billed.sum, "kWh", a.rate));
      if (treatment === "unconfirmed" && group) {
        ctx.extraNotIncluded.set(`${kind}:${a.code}`, {
          code: `${kind}:${a.code}`,
          label: `${ADJUSTMENT_LABELS[kind]} (${a.code})`,
          reason: `Not included: no official source confirms whether ${GROUP_LABELS[group]} pay it in this billing month.`,
        });
      }
    }
  }

  // Part of the period not covered by any approved tariff: the covered days' share only (derived rule).
  if (share) {
    derived.add("partial_coverage");
    lines = lines.map((l) => ({
      ...l,
      share,
      amountPaisa: Number(mulDivRound(int(l.amountPaisa), int(share.days), int(share.ofDays), 0).v),
    }));
  }

  // A version that replaced a withdrawn one (e.g. notified mid-month but backdated): say so.
  if (version.replacesVersionCode) {
    const source = sourceOf(data, version.sourceId);
    const notified = source?.notificationDate ?? null;
    const backdated = notified !== null && notified > version.effectiveFrom;
    notes.push(
      `${version.code} replaced ${version.replacesVersionCode}` +
        (backdated ? `: it was notified on ${formatDayKey(notified)} and applies from ${formatDayKey(version.effectiveFrom)}` : "") +
        ". Estimates for these dates were recalculated with it.",
    );
  }

  const chargesBeforeTaxesPaisa = lines.reduce((s, l) => s + l.amountPaisa, 0);
  const salesRule = data.taxRules.find((t) => t.code === "SALES_TAX" && t.treatment === "estimate" && taxRuleInForce(t, input.billingMonth));
  const salesExcluded = salesRule?.excludedProviders.some((e) => e.providerId === input.providerId) ?? false;
  const salesTax =
    salesRule && !salesExcluded && salesRule.ratePercent
      ? {
          label: "Estimated sales tax on the charges shown",
          ratePercent: salesRule.ratePercent,
          amountPaisa: toPaisaRounded(mulDivRound({ v: BigInt(chargesBeforeTaxesPaisa), s: 2 }, mustScaled(salesRule.ratePercent), mustScaled("100"), 2)),
          source: sourceOf(data, salesRule.sourceId),
        }
      : null;

  for (const rule of data.taxRules.filter((t) => t.treatment === "note_only" && taxRuleInForce(t, input.billingMonth))) {
    if (rule.excludedProviders.some((e) => e.providerId === input.providerId)) continue;
    const total = chargesBeforeTaxesPaisa + (salesTax?.amountPaisa ?? 0);
    // "Near" = within 10% below the threshold.
    const threshold = rule.noteThreshold === null ? null : toPaisaRounded(mustScaled(rule.noteThreshold));
    if (threshold === null || total * 10 >= threshold * 9) notes.push(rule.notes ?? `${rule.name} may apply to this bill. It is not included in the estimate.`);
  }

  return {
    version: {
      id: version.id,
      code: version.code,
      effectiveFrom: version.effectiveFrom,
      effectiveTo: version.effectiveTo,
      effectiveFromUncertainUntil: version.effectiveFromUncertainUntil,
    },
    shownBecause: candidate.shownBecause,
    source: sourceOf(data, version.sourceId),
    sameAs: [],
    rateClass,
    lines,
    chargesBeforeTaxesPaisa,
    atLeast: lines.some((l) => l.atLeast),
    salesTax,
    billedUnits: format(billed.sum),
    carriedForwardUnits: carried ? format(carried) : null,
    derivedRules: [...derived],
    notes,
  };
}

export function estimateBill(dataIn: TariffData, input: EstimateInput): EstimateOutcome {
  // --- Input ---------------------------------------------------------------------
  if (!isDateKey(input.period.start) || !isDateKey(input.period.end) || !isMonthKey(input.billingMonth)) {
    return unavailable("invalid_input", "The reading period or billing month is not valid.");
  }
  const periodDays = daysBetween(input.period.start, input.period.end);
  if (periodDays <= 0) return unavailable("invalid_input", "The reading period must be at least one day long.");
  const tou = input.units.kind === "time_of_use";
  if (tou !== (input.meteringMode === "time_of_use")) {
    return unavailable("invalid_input", "The readings do not match the meter's metering mode.");
  }
  const rawUnits =
    input.units.kind === "total"
      ? { total: parseUnits(input.units.total) }
      : { peak: parseUnits(input.units.peak), offPeak: parseUnits(input.units.offPeak) };
  if (Object.values(rawUnits).some((u) => u === null)) return unavailable("invalid_input", "The units are not valid.");

  // --- Cases with no confirmed rule ----------------------------------------------------
  const c = input.connection;
  if (input.category.sector !== "residential") {
    return unavailable("not_residential", "Estimates are available for residential connections only.");
  }
  if (c.hasNetMetering) return unavailable("net_metering", "No estimate for net-metered connections: export credits are not modelled.");
  if (c.isPrepaid) return unavailable("prepaid", "No estimate for prepaid connections: their billing rules are not confirmed.");
  const load = c.sanctionedLoadKw === null ? null : scaled(c.sanctionedLoadKw);
  if (load === null || load.v <= 0n) {
    return unavailable("sanctioned_load_missing", "Add the sanctioned load from your bill to see an estimate.");
  }
  if (!tou && compare(load, mustScaled("5")) >= 0) {
    return unavailable(
      "needs_time_of_use_readings",
      "Connections of 5 kW or more are billed on time-of-use rates. No estimate without separate peak and off-peak readings.",
    );
  }
  if (!tou && c.residentialStatus === null) {
    return unavailable("status_not_confirmed", "Confirm the residential status printed on your bill (lifeline, protected or unprotected) to see an estimate.");
  }

  // --- Approved versions and the days they cover ---------------------------------------
  const data: TariffData = { ...dataIn, versions: dataIn.versions.filter((v) => v.status === "approved") };
  const all = data.versions
    .filter((v) => v.providerId === input.providerId && v.tariffCategoryId === input.category.id)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  const rawTotal = rawUnits.total ?? add(rawUnits.peak!, rawUnits.offPeak!);
  const coverage = coverageFor(all, input.period.start, input.period.end, rawTotal);
  if (coverage.coveredDays === 0) {
    return unavailable(
      "no_approved_tariff",
      `No approved tariff is available for this provider from ${formatDayKey(input.period.start)} to ${formatDayKey(addDays(input.period.end, -1))} yet.`,
    );
  }
  const { candidates, uncertainStarts } = candidatesFor(all, input);

  // --- Units billed (long periods are pro-rated; derived rule) --------------------------
  const monthDays = daysInMonth(input.billingMonth);
  const long = periodDays > monthDays;
  const billedWith = (days: number): Billed => {
    const prorate = (u: Scaled) => (long ? mulDivRound(u, int(days), int(periodDays), 0) : u);
    if (input.units.kind === "total") {
      const total = prorate(rawUnits.total!);
      return { total, peak: null, offPeak: null, sum: total };
    }
    const peak = prorate(rawUnits.peak!);
    const offPeak = prorate(rawUnits.offPeak!);
    return { total: null, peak, offPeak, sum: add(peak, offPeak) };
  };
  const billed = billedWith(monthDays);
  const carried = long ? sub(rawTotal, billed.sum) : null;

  // --- Lifeline limits (S.R.O. 46(I)/2026 Annex-V, A-1 definitions) -----------------------
  if (!tou && c.residentialStatus === "lifeline") {
    if (c.meterType !== "single_phase" || compare(load, mustScaled("1")) > 0 || compare(billed.sum, mustScaled("100")) > 0) {
      return unavailable(
        "status_does_not_fit",
        "Lifeline applies to single-phase connections up to 1 kW using up to 100 units. Check the status on your bill; no estimate until it fits.",
      );
    }
  }

  // --- Per version ---------------------------------------------------------------
  const share = coverage.coveredDays < periodDays ? { days: coverage.coveredDays, ofDays: periodDays } : null;
  const ctx: Context = { data, input, load, tou, long, share, extraNotIncluded: new Map() };
  const estimates: VersionEstimate[] = [];
  for (const candidate of candidates) {
    const estimate = estimateVersion(ctx, candidate, billed, carried);
    if ("status" in estimate) return estimate;
    // The Consumer Service Manual's examples pro-rate to 30 days, not the month's days.
    if (long && monthDays !== CSM_DAYS) {
      const billed30 = billedWith(CSM_DAYS);
      const alt = estimateVersion(ctx, candidate, billed30, sub(rawTotal, billed30.sum));
      if (!("status" in alt)) {
        const energyLabels = (e: VersionEstimate) => e.lines.filter((l) => l.kind === "energy").map((l) => l.label.replace(/^Energy[^(]*/, "")).join();
        const slabChanged = energyLabels(alt) !== energyLabels(estimate) || alt.rateClass !== estimate.rateClass;
        if (slabChanged || alt.chargesBeforeTaxesPaisa !== estimate.chargesBeforeTaxesPaisa) {
          estimate.notes.push(
            `The tariff terms pro-rate a long reading period to the ${monthDays} days of the billing month (used here). ` +
              `The Consumer Service Manual's examples use 30 days instead: that bills ${alt.billedUnits} units${slabChanged ? ", in a different slab," : ""} ` +
              `and gives ${rupees(alt.chargesBeforeTaxesPaisa)} before taxes instead of ${rupees(estimate.chargesBeforeTaxesPaisa)}. Your bill may differ.`,
          );
        }
      }
    }
    estimates.push(estimate);
  }

  const notIncluded = notIncludedFor(data, input);
  notIncluded.push(...ctx.extraNotIncluded.values());
  for (const gap of coverage.missing) {
    notIncluded.unshift({
      code: `UNCOVERED_${gap.from}`,
      label: `Usage from ${formatDayKey(gap.from)} to ${formatDayKey(lastDay(gap))} (${gap.days} days, about ${gap.approxUnits} units)`,
      reason: "Not included: no approved tariff covers these dates yet. The estimate is for the covered days only.",
    });
  }

  // Versions that give exactly the same result are shown once, naming every version.
  const shown = mergeIdentical(estimates);
  const cardOf = (code: string) => shown.findIndex((e) => e.version.code === code || e.sameAs.some((s) => s.version.code === code));

  let multipleVersionsNote: string | null = null;
  if (uncertainStarts.length > 0) {
    multipleVersionsNote = uncertainStarts
      .map((u) => {
        const previous = u.previousVersionCode ?? "the previous version";
        const window = `${u.versionCode} started on a day between ${formatDayKey(u.from)} and ${formatDayKey(addDays(u.until, -1))}; the notification gives no start date. `;
        const same = u.previousVersionCode !== null && cardOf(u.previousVersionCode) === cardOf(u.versionCode);
        return same
          ? window + `This period touches those dates, but ${previous} and ${u.versionCode} give the same lines and total for it, so one estimate is shown.`
          : window +
              `This period touches those dates, so it is shown under ${previous} and ${u.versionCode} separately. ` +
              `Your bill follows one of them; they are never blended.`;
      })
      .join(" ");
  } else if (estimates.length > 1) {
    multipleVersionsNote =
      shown.length === 1
        ? `This period falls under ${estimates.map((e) => e.version.code).join(" and ")}. They give the same lines and total for it, so one estimate is shown.`
        : "This period falls under more than one tariff version. No rule for splitting a period was found, so the estimate is shown under each version.";
  }

  return {
    status: "estimated",
    estimates: shown,
    notIncluded,
    multipleVersionsNote,
    coverage: share ? coverage : null,
    uncertainStarts,
  };
}

/** What must match for two versions to be shown as one estimate. */
function resultSignature(e: VersionEstimate): string {
  return JSON.stringify([
    e.rateClass,
    e.billedUnits,
    e.carriedForwardUnits,
    e.chargesBeforeTaxesPaisa,
    e.atLeast,
    e.salesTax && [e.salesTax.ratePercent, e.salesTax.amountPaisa],
    e.lines.map((l) => [l.kind, l.label, l.quantity, l.unit, l.rate, l.amountPaisa, l.atLeast ?? false, l.share ?? null]),
  ]);
}

/** One estimate per distinct result; the later versions with the same result are listed under sameAs. */
function mergeIdentical(estimates: VersionEstimate[]): VersionEstimate[] {
  const out: VersionEstimate[] = [];
  const bySignature = new Map<string, VersionEstimate>();
  for (const e of estimates) {
    const key = resultSignature(e);
    const first = bySignature.get(key);
    if (!first) {
      bySignature.set(key, e);
      out.push(e);
      continue;
    }
    first.sameAs.push({ version: e.version, shownBecause: e.shownBecause, source: e.source });
    for (const rule of e.derivedRules) if (!first.derivedRules.includes(rule)) first.derivedRules.push(rule);
    for (const note of e.notes) if (!first.notes.includes(note)) first.notes.push(note);
  }
  return out;
}

/**
 * Slab limits of the approved version in force on a day, for neutral "near a
 * slab" notes. Null when there is no approved version or no usable slabs.
 */
export function slabLimits(
  data: TariffData,
  q: { providerId: string; categoryId: string; rateClass: TariffRateClass; day: DateKey },
): { limits: number[]; method: TariffSlabMethod } | null {
  const version = data.versions.find(
    (v) =>
      v.status === "approved" &&
      v.providerId === q.providerId &&
      v.tariffCategoryId === q.categoryId &&
      v.effectiveFrom <= q.day &&
      (v.effectiveTo === null || q.day < v.effectiveTo),
  );
  const rows = version ? slabs(version, q.rateClass, "total") : null;
  if (!rows) return null;
  return { limits: rows.filter((r) => r.toUnits !== null).map((r) => Number(r.toUnits)), method: rows[0].slabMethod };
}

function notIncludedFor(data: TariffData, input: EstimateInput): NotIncludedItem[] {
  const items = new Map([...ALWAYS_LISTED, ...(PROVIDER_LISTED[input.providerId] ?? [])].map((i) => [i.code, { ...i }]));
  for (const rule of data.taxRules.filter((t) => taxRuleInForce(t, input.billingMonth))) {
    const excluded = rule.excludedProviders.find((e) => e.providerId === input.providerId);
    if (rule.treatment === "estimate" && !excluded) items.delete(rule.code);
    else if (rule.treatment === "estimate" && excluded) items.set(rule.code, { code: rule.code, label: rule.name, reason: `Not included: ${excluded.reason}` });
    else if (rule.treatment === "not_included") items.set(rule.code, { code: rule.code, label: rule.name, reason: rule.notes ?? "Not included: unconfirmed." });
    else if (rule.treatment === "note_only") items.set(rule.code, { code: rule.code, label: rule.name, reason: "Not included: see the note." });
  }
  // An adjustment with no approved rate for this billing month is "not included", never zero.
  for (const kind of Object.keys(ADJUSTMENT_LABELS) as TariffAdjustmentKind[]) {
    if (!data.adjustments.some((a) => a.kind === kind && adjustmentApplies(a, input.providerId, input.billingMonth))) {
      items.set(kind, { code: kind, label: ADJUSTMENT_LABELS[kind], reason: "Not included: no approved rate for this billing month." });
    }
  }
  return [...items.values()];
}
