import type { MeterType, MeteringMode, ResidentialStatus } from "@/domain/connections/types";
import type { TariffSector } from "@/domain/providers/types";
import { daysBetween, firstOfMonth, isDateKey, isMonthKey, type DateKey, type MonthKey } from "@/domain/shared/time";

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
  TariffAdjustmentKind,
  TariffCharge,
  TariffData,
  TariffRateClass,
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
  | "effective_date_derived";

export const DERIVED_RULES: Record<DerivedRuleCode, string> = {
  whole_slab_unprotected:
    "Unprotected: all units are charged at the rate of the slab the total falls in. Worked out from the tariff note that only protected consumers get the previous-slab benefit, and the Consumer Service Manual example.",
  fixed_charge_slab_by_total: "The fixed charge of the slab the month's total falls in is used. The schedule does not say which slab's fixed charge applies.",
  minimum_charge_as_floor: "Where no fixed charge applies, the minimum monthly charge is used as a floor on the energy charge.",
  long_period_proration:
    "The reading period is longer than the billing month, so units are pro-rated to the days in the billing month to pick the slab; the rest is shown as carried forward to the next bill.",
  rounding: "No rounding rule was found. Units and kW are used exactly; each line is rounded to the nearest paisa.",
  effective_date_derived: "The start date of this tariff version is worked out from the notification, not printed in it.",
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
}

export interface NotIncludedItem {
  code: string;
  label: string;
  reason: string;
}

export interface VersionEstimate {
  version: { id: string; code: string; effectiveFrom: DateKey; effectiveTo: DateKey | null };
  source: TariffSource | null;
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
    }
  | { status: "unavailable"; reason: UnavailableReason; message: string };

const UNITS_SCALE = 2;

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

const ADJUSTMENT_LABELS: Record<TariffAdjustmentKind, string> = {
  fuel_charges_adjustment: "Fuel charges adjustment",
  quarterly_adjustment: "Quarterly tariff adjustment",
};

const unavailable = (reason: UnavailableReason, message: string): EstimateOutcome => ({ status: "unavailable", reason, message });

function daysInMonth(month: MonthKey): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function parseUnits(value: string): Scaled | null {
  const u = scaled(value);
  return u && u.v >= 0n && u.s <= UNITS_SCALE ? u : null;
}

/** Versions in force on any day of [start, end] (end inclusive). */
function versionsFor(data: TariffData, input: EstimateInput): TariffVersion[] {
  return data.versions
    .filter(
      (v) =>
        v.status === "approved" &&
        v.providerId === input.providerId &&
        v.tariffCategoryId === input.category.id &&
        v.effectiveFrom <= input.period.end &&
        (v.effectiveTo === null || v.effectiveTo > input.period.start),
    )
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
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
  const fiveKw = mustScaled("5");
  if (!tou && compare(load, fiveKw) >= 0) {
    return unavailable(
      "needs_time_of_use_readings",
      "Connections of 5 kW or more are billed on time-of-use rates. No estimate without separate peak and off-peak readings.",
    );
  }
  if (!tou && c.residentialStatus === null) {
    return unavailable("status_not_confirmed", "Confirm the residential status printed on your bill (lifeline, protected or unprotected) to see an estimate.");
  }

  const data: TariffData = { ...dataIn, versions: dataIn.versions.filter((v) => v.status === "approved") };
  const versions = versionsFor(data, input);
  if (versions.length === 0) {
    return unavailable("no_approved_tariff", "No approved tariff is available for this provider and period yet.");
  }

  // --- Units billed (long periods are pro-rated; derived rule) --------------------------
  const monthDays = daysInMonth(input.billingMonth);
  const long = periodDays > monthDays;
  const prorate = (u: Scaled) => (long ? mulDivRound(u, { v: BigInt(monthDays), s: 0 }, { v: BigInt(periodDays), s: 0 }, 0) : u);
  const billed = input.units.kind === "total" ? { total: prorate(rawUnits.total!) } : { peak: prorate(rawUnits.peak!), offPeak: prorate(rawUnits.offPeak!) };
  const billedTotal = billed.total ?? add(billed.peak!, billed.offPeak!);
  const rawTotal = rawUnits.total ?? add(rawUnits.peak!, rawUnits.offPeak!);
  const carried = long ? sub(rawTotal, billedTotal) : null;

  // --- Status limits (S.R.O. 46(I)/2026 Annex-V, A-1 definitions) ------------------------
  if (!tou && c.residentialStatus === "lifeline") {
    if (c.meterType !== "single_phase" || compare(load, mustScaled("1")) > 0 || compare(billedTotal, mustScaled("100")) > 0) {
      return unavailable(
        "status_does_not_fit",
        "Lifeline applies to single-phase connections up to 1 kW using up to 100 units. Check the status on your bill; no estimate until it fits.",
      );
    }
  }
  if (!tou && c.residentialStatus === "protected" && compare(billedTotal, mustScaled("200")) > 0) {
    return unavailable("status_does_not_fit", "Protected status covers up to 200 units a month. Above that, how the bill changes is not confirmed, so no estimate.");
  }

  // --- Per version ---------------------------------------------------------------
  const estimates: VersionEstimate[] = [];
  for (const version of versions) {
    const derived = new Set<DerivedRuleCode>(["rounding"]);
    if (long) derived.add("long_period_proration");
    if (version.effectiveFromBasis === "derived") derived.add("effective_date_derived");
    const lines: EstimateLine[] = [];
    let fixedRow: TariffCharge | null = null;

    if (input.units.kind === "total") {
      const rateClass = c.residentialStatus as TariffRateClass;
      const rows = slabs(version, rateClass, "total");
      if (!rows) return unavailable("tariff_incomplete", `The approved tariff ${version.code} has no usable slabs for this status.`);
      const energy = energyLines(rows, billed.total!, "Energy");
      if (!energy) return unavailable("tariff_incomplete", `The approved tariff ${version.code} does not cover this many units.`);
      lines.push(...energy);
      if (rateClass === "unprotected" && rows[0].slabMethod === "whole_slab") derived.add("whole_slab_unprotected");
      fixedRow = slabFor(rows, billed.total!);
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
          const share = mul(load, mustScaled(fixedRow.billingDemandShare));
          const mdi = input.mdiKw === null ? null : scaled(input.mdiKw);
          if (input.mdiKw !== null && (mdi === null || mdi.v < 0n)) return unavailable("invalid_input", "The MDI is not valid.");
          const kw = mdi === null ? share : max(share, mdi);
          lines.push(
            line("fixed", mdi === null ? "Fixed charge (at least: MDI not given)" : "Fixed charge (billing demand)", roundTo(kw, 6), "kW", fixedRow.fixedCharge, {
              atLeast: mdi === null,
            }),
          );
          break;
        }
      }
    } else if (!tou && c.residentialStatus !== "lifeline") {
      const minimum = c.meterType === "single_phase" ? version.minimumChargeSinglePhase : version.minimumChargeThreePhase;
      if (minimum === null) return unavailable("tariff_incomplete", `The approved tariff ${version.code} has no minimum charge.`);
      const energyPaisa = lines.reduce((s, l) => s + l.amountPaisa, 0);
      const minimumPaisa = toPaisaRounded(mustScaled(minimum));
      if (energyPaisa < minimumPaisa) {
        derived.add("minimum_charge_as_floor");
        lines.push({
          kind: "minimum",
          label: "Minimum monthly charge (top-up)",
          quantity: "1",
          unit: "month",
          rate: format(roundTo(mustScaled(minimum), 2)),
          amountPaisa: minimumPaisa - energyPaisa,
          derived: "minimum_charge_as_floor",
        });
      }
    }

    // Adjustments by billing month.
    for (const kind of Object.keys(ADJUSTMENT_LABELS) as TariffAdjustmentKind[]) {
      const applicable = data.adjustments.filter((a) => a.kind === kind && adjustmentApplies(a, input.providerId, input.billingMonth));
      for (const a of applicable) {
        const exempt = !tou && c.residentialStatus === "lifeline" && a.exemptions.includes("lifeline");
        if (!exempt) lines.push(line("adjustment", `${ADJUSTMENT_LABELS[kind]} (${a.code})`, billedTotal, "kWh", a.rate));
      }
    }

    const chargesBeforeTaxesPaisa = lines.reduce((s, l) => s + l.amountPaisa, 0);
    const salesRule = data.taxRules.find(
      (t) => t.code === "SALES_TAX" && t.treatment === "estimate" && taxRuleInForce(t, input.billingMonth),
    );
    const salesExcluded = salesRule?.excludedProviders.some((e) => e.providerId === input.providerId) ?? false;
    const salesTax =
      salesRule && !salesExcluded && salesRule.ratePercent
        ? {
            label: "Estimated sales tax on the charges shown",
            ratePercent: salesRule.ratePercent,
            amountPaisa: toPaisaRounded(
              mulDivRound({ v: BigInt(chargesBeforeTaxesPaisa), s: 2 }, mustScaled(salesRule.ratePercent), mustScaled("100"), 2),
            ),
            source: sourceOf(data, salesRule.sourceId),
          }
        : null;

    const notes: string[] = [];
    for (const rule of data.taxRules.filter((t) => t.treatment === "note_only" && taxRuleInForce(t, input.billingMonth))) {
      if (rule.excludedProviders.some((e) => e.providerId === input.providerId)) continue;
      const total = chargesBeforeTaxesPaisa + (salesTax?.amountPaisa ?? 0);
      // "Near" = within 10% below the threshold.
      const threshold = rule.noteThreshold === null ? null : toPaisaRounded(mustScaled(rule.noteThreshold));
      if (threshold === null || total * 10 >= threshold * 9) notes.push(rule.notes ?? `${rule.name} may apply to this bill. It is not included in the estimate.`);
    }

    estimates.push({
      version: { id: version.id, code: version.code, effectiveFrom: version.effectiveFrom, effectiveTo: version.effectiveTo },
      source: sourceOf(data, version.sourceId),
      lines,
      chargesBeforeTaxesPaisa,
      atLeast: lines.some((l) => l.atLeast),
      salesTax,
      billedUnits: format(billedTotal),
      carriedForwardUnits: carried ? format(carried) : null,
      derivedRules: [...derived],
      notes,
    });
  }

  return {
    status: "estimated",
    estimates,
    notIncluded: notIncludedFor(data, input),
    multipleVersionsNote:
      estimates.length > 1
        ? "This period falls under more than one tariff version. No rule for splitting a period was found, so the estimate is shown under each version."
        : null,
  };
}

function notIncludedFor(data: TariffData, input: EstimateInput): NotIncludedItem[] {
  const items = new Map(ALWAYS_LISTED.map((i) => [i.code, { ...i }]));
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
