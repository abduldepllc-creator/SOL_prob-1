import { OWNER_SETTINGS } from "@/config/owner-settings";
import type { BillLineItem, BillLineItemType, BillRegisterReading } from "@/domain/bills/types";
import type { MeterRecord, ResidentialStatus } from "@/domain/connections/types";
import { divRound, effectiveReadings, scaledToDecimal } from "@/domain/readings/usage";
import type { ReadingForUsage } from "@/domain/readings/types";
import { toScaledBigInt } from "@/domain/shared/decimal";
import { formatPaisa, toPaisa } from "@/domain/shared/money";
import { addMonths, daysBetween, formatDayKey, toDateKey, type DateKey, type MonthKey } from "@/domain/shared/time";
import { slabLimits } from "@/domain/tariffs/estimate";
import type { TariffData, TariffRateClass } from "@/domain/tariffs/types";

import { splitMoney, splitUnits, type MoneySplit, type SplitBill, type UnitsSplit } from "./split";
import { TARIFF_TERMS } from "./tariff-terms";

/**
 * Bill investigator (Phase 4A, spec module G). Pure.
 *
 * Compares one bill with the previous bill and with the same month last year,
 * compares units PER DAY (so a longer billing period is not mistaken for
 * higher use), splits the change in paisa (see split.ts) and lists findings.
 *
 * Wording rules: plain words; a difference is "worth checking", never proof
 * of a mistake; no appliance is named; nobody is accused of theft or of a
 * faulty meter; every finding has a simple next step. Limits come from the
 * owner's settings (src/config/owner-settings.ts), official limits from
 * tariff-terms.ts.
 */

export interface InvestigatorBill {
  id: string;
  billingMonth: MonthKey;
  readingDate: DateKey | null;
  unitsBilled: string | null;
  amountPayablePaisa: number;
  tariffCategoryId: string | null;
  readingEstimated: boolean | null;
  registers: readonly BillRegisterReading[];
  lineItems: readonly Pick<BillLineItem, "type" | "amountPaisa">[];
}

export interface InvestigateInput {
  billId: string;
  /** Every bill of the connection (any order). */
  bills: readonly InvestigatorBill[];
  meters: readonly Pick<MeterRecord, "id" | "installedAt" | "removedAt" | "multiplier" | "meteringMode">[];
  /** The user's own readings of the connection (any status; corrections included). */
  readings: readonly ReadingForUsage[];
  /** Confirmed by the user per connection; null = not confirmed (no slab or status notes). */
  residentialStatus: ResidentialStatus | null;
  /** Approved tariff rows (for slab and tariff-change notes); null when not available. */
  tariff: { data: TariffData; providerId: string; connectionCategoryId: string } | null;
}

export type FindingLevel = "worth_checking" | "info";

export type FindingCode =
  // About the chosen bill
  | "first_bill"
  | "reading_estimated"
  | "reading_missing"
  | "reading_changed"
  | "meter_replaced"
  | "own_readings_corrected"
  | "own_readings_differ"
  | "arrears"
  | "credits"
  | "line_items_missing"
  // About a comparison
  | "use_change"
  | "days_change"
  | "missing_months"
  | "line_type_missing"
  | "slab_changed"
  | "protected_limit"
  | "lifeline_limit"
  | "tariff_changed"
  | "category_changed";

export interface Finding {
  code: FindingCode;
  level: FindingLevel;
  title: string;
  detail: string;
  /** A simple next step the user can take. */
  nextStep: string | null;
}

export interface BillFacts {
  id: string;
  billingMonth: MonthKey;
  readingDate: DateKey | null;
  /** Reading date of the bill before it, when that bill is for the month just before. */
  periodStart: DateKey | null;
  units: string | null;
  /** Billing days, or null when unknown (no bill for the month before, or a reading date missing). */
  days: number | null;
  /** Units per day, 2 decimals; null when units or days are unknown. */
  unitsPerDay: string | null;
  amountPayablePaisa: number;
  hasEnergyLine: boolean;
}

export type ComparisonKind = "previous" | "same_month_last_year";

export interface Comparison {
  kind: ComparisonKind;
  base: BillFacts;
  current: BillFacts;
  /** Billing months with no bill between the two bills (previous-bill comparison only). */
  missingMonths: MonthKey[];
  /** Change in units per day, whole percent, rounded; null when not comparable. */
  unitsPerDayChangePercent: number | null;
  /** Change in total units, 2 decimals; null when units are missing on either bill. */
  unitsChange: string | null;
  /** Change in billing days; null when unknown on either bill. */
  daysChange: number | null;
  unitsSplit: UnitsSplit | null;
  money: MoneySplit;
  findings: Finding[];
}

export interface Investigation {
  bill: BillFacts;
  findings: Finding[];
  comparisons: Comparison[];
  /** True when the bill itself or any comparison has a "worth checking" finding. */
  worthChecking: boolean;
}

const LIMITS = OWNER_SETTINGS.investigator;
const rs = (paisa: number) => formatPaisa(toPaisa(Math.abs(paisa)));
const units2 = (hundredths: bigint) => {
  const text = scaledToDecimal(hundredths < 0n ? -hundredths : hundredths, 2).replace(/\.00$/, "");
  return text.replace(/(\.\d)0$/, "$1");
};
const fmtUnits = (u: string) => units2(toScaledBigInt(u.replace(/^-/, ""), 2));
const monthName = (m: MonthKey) => {
  const [y, mm] = m.split("-").map(Number);
  return `${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][mm - 1]} ${y}`;
};
const sumType = (b: InvestigatorBill, ...types: BillLineItemType[]) =>
  b.lineItems.filter((li) => types.includes(li.type)).reduce((s, li) => s + li.amountPaisa, 0);

/** Facts for one bill; its days come from the bill for the month just before, if there is one. */
function factsFor(bill: InvestigatorBill, all: readonly InvestigatorBill[]): BillFacts {
  const before = all.find((b) => b.billingMonth === addMonths(bill.billingMonth, -1)) ?? null;
  const periodStart = before?.readingDate ?? null;
  const days = periodStart && bill.readingDate && bill.readingDate > periodStart ? daysBetween(periodStart, bill.readingDate) : null;
  const unitsPerDay =
    bill.unitsBilled !== null && days ? scaledToDecimal(divRound(toScaledBigInt(bill.unitsBilled, 2), BigInt(days)), 2) : null;
  return {
    id: bill.id,
    billingMonth: bill.billingMonth,
    readingDate: bill.readingDate,
    periodStart,
    units: bill.unitsBilled,
    days,
    unitsPerDay,
    amountPayablePaisa: bill.amountPayablePaisa,
    hasEnergyLine: bill.lineItems.some((li) => li.type === "energy"),
  };
}

const splitBill = (b: InvestigatorBill, f: BillFacts): SplitBill => ({
  unitsBilled: b.unitsBilled,
  days: f.days,
  amountPayablePaisa: b.amountPayablePaisa,
  lineItems: b.lineItems,
});

// ---------------------------------------------------------------------------
// Findings about the chosen bill
// ---------------------------------------------------------------------------

function billFindings(input: InvestigateInput, bill: InvestigatorBill, facts: BillFacts, earlier: InvestigatorBill | null): Finding[] {
  const out: Finding[] = [];
  if (!earlier) {
    out.push({
      code: "first_bill",
      level: "info",
      title: "This is the first bill saved for this connection",
      detail: "There is no earlier bill to compare it with yet.",
      nextStep: "Add an earlier bill, or come back after the next one, to see what changed.",
    });
  }
  if (bill.readingEstimated === true) {
    out.push({
      code: "reading_estimated",
      level: "worth_checking",
      title: "The bill says the reading was estimated",
      detail: "The units on this bill may not come from your meter. The next bill usually corrects an estimate up or down.",
      nextStep: "Read your meter yourself and add the reading, so you can compare it with the next bill.",
    });
  }
  const missing: string[] = [];
  if (bill.unitsBilled === null) missing.push("the units billed");
  if (bill.readingDate === null) missing.push("the reading date");
  if (bill.registers.length === 0 || bill.registers.some((r) => r.previousReading === null || r.currentReading === null)) {
    missing.push("the previous or present meter reading");
  }
  if (missing.length) {
    out.push({
      code: "reading_missing",
      level: "worth_checking",
      title: "A reading is missing",
      detail: `This bill is missing ${missing.join(", ")}, so some comparisons cannot be made.`,
      nextStep: "Check the bill and add what is missing (edit the bill).",
    });
  }
  // The previous reading printed on this bill against the present reading on the bill before it (same meter).
  const before = input.bills.find((b) => b.billingMonth === addMonths(bill.billingMonth, -1)) ?? null;
  const replaced = meterReplacedIn(input, facts.periodStart ?? earlier?.readingDate ?? null, bill.readingDate);
  if (before && !replaced) {
    for (const r of bill.registers) {
      const last = before.registers.find((x) => x.register === r.register);
      if (r.previousReading === null || !last || last.currentReading === null) continue;
      if (toScaledBigInt(r.previousReading, 2) !== toScaledBigInt(last.currentReading, 2)) {
        out.push({
          code: "reading_changed",
          level: "worth_checking",
          title: "The starting reading is different from the last bill",
          detail: `This bill starts from ${fmtUnits(r.previousReading)}, but the ${monthName(before.billingMonth)} bill ended at ${fmtUnits(last.currentReading)}. The reading may have been corrected, or a value may have been typed differently.`,
          nextStep: "Compare the readings printed on both bills with what you saved.",
        });
        break;
      }
    }
  }
  if (replaced) {
    out.push({
      code: "meter_replaced",
      level: "info",
      title: "The meter was replaced during this bill",
      detail: "The units on this bill can include the old meter and the new one, and the readings start again from the new meter.",
      nextStep: "Check that the bill shows the old meter's final reading and the new meter's first reading.",
    });
  }
  out.push(...ownReadingFindings(input, bill, facts, replaced));
  const arrears = sumType(bill, "arrears");
  if (arrears !== 0) {
    out.push({
      code: "arrears",
      level: "info",
      title: `${rs(arrears)} is arrears`,
      detail: "Arrears are unpaid amounts carried over from earlier bills. They are not new electricity use.",
      nextStep: "Check your payment receipts for the earlier months.",
    });
  }
  const credits = sumType(bill, "credit");
  if (credits !== 0) {
    out.push({
      code: "credits",
      level: "info",
      title: `${rs(credits)} of credits`,
      detail: "Credits lower this bill. If the next bill has none, it will look higher even with the same use.",
      nextStep: null,
    });
  }
  if (!facts.hasEnergyLine) {
    out.push({
      code: "line_items_missing",
      level: "info",
      title: "The charges are not entered",
      detail: "Without the energy charge line, only the units and days can be explained, not the rupees.",
      nextStep: "Edit the bill and add its charges, at least the energy charge.",
    });
  }
  return out;
}

/** Whether a meter of the connection was installed or removed in (from, to]. */
function meterReplacedIn(input: InvestigateInput, from: DateKey | null, to: DateKey | null): boolean {
  if (!from || !to) return false;
  return input.meters.some(
    (m) => (m.installedAt !== null && m.installedAt > from && m.installedAt <= to) || (m.removedAt !== null && m.removedAt > from && m.removedAt <= to),
  );
}

function ownReadingFindings(input: InvestigateInput, bill: InvestigatorBill, facts: BillFacts, replaced: boolean): Finding[] {
  const out: Finding[] = [];
  const day = (r: ReadingForUsage) => toDateKey(Date.parse(r.readAt));
  const from = facts.periodStart;
  const to = bill.readingDate;
  if (from && to && input.readings.some((r) => r.supersedesId !== null && day(r) >= from && day(r) <= to)) {
    out.push({
      code: "own_readings_corrected",
      level: "info",
      title: "One of your readings in this period was corrected",
      detail: "Only the corrected value is used here. The earlier value stays in your reading history.",
      nextStep: null,
    });
  }
  // Your own reading on the same date as a reading printed on the bill (decision, Part A 2): more than the owner's
  // limit apart is worth checking, a smaller difference is information. The start date is skipped after a meter
  // replacement (the old and the new meter's readings are not comparable).
  const effective = effectiveReadings(input.readings);
  const checks: { date: DateKey; which: "previous" | "present" }[] = [];
  if (to) checks.push({ date: to, which: "present" });
  if (from && !replaced) checks.push({ date: from, which: "previous" });
  let worst: { gap: bigint; own: string; printed: string; date: DateKey; which: "previous" | "present" } | null = null;
  for (const { date, which } of checks) {
    // Only a reading of the meter that was in place on that date (installed on or before it, or date not known; not removed before it).
    const onMeter = new Set(input.meters.filter((m) => (m.installedAt === null || m.installedAt <= date) && (m.removedAt === null || m.removedAt >= date)).map((m) => m.id));
    const own = [...effective].reverse().find((r) => day(r) === date && onMeter.has(r.meterId));
    if (!own) continue;
    for (const r of bill.registers) {
      const printed = which === "present" ? r.currentReading : r.previousReading;
      const mine = own.values.find((v) => v.register === r.register);
      if (printed === null || !mine) continue;
      const diff = toScaledBigInt(mine.value, 2) - toScaledBigInt(printed, 2);
      const gap = diff < 0n ? -diff : diff;
      if (gap > 0n && (!worst || gap > worst.gap)) worst = { gap, own: mine.value, printed, date, which };
    }
  }
  if (worst) {
    const limit = BigInt(LIMITS.ownReadingDifferenceUnits) * 100n;
    const big = worst.gap > limit;
    out.push({
      code: "own_readings_differ",
      level: big ? "worth_checking" : "info",
      title: big ? "Your own reading is different from the bill's reading" : "Your own reading is slightly different from the bill's reading",
      detail: `On ${formatDayKey(worst.date)} you read ${fmtUnits(worst.own)}; the bill's ${worst.which} reading for that date is ${fmtUnits(worst.printed)} (${units2(worst.gap)} apart).`,
      nextStep: big ? "Look at your meter again and compare it with the reading printed on the bill." : null,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Comparisons
// ---------------------------------------------------------------------------

function percentChange(base: BillFacts, current: BillFacts): number | null {
  if (base.units === null || current.units === null) return null;
  const u0 = toScaledBigInt(base.units, 2);
  const u1 = toScaledBigInt(current.units, 2);
  if (base.days && current.days) {
    if (u0 === 0n) return null;
    // (u1/d1 − u0/d0) ÷ (u0/d0) × 100 = (u1·d0 − u0·d1) × 100 ÷ (u0·d1)
    return Number(divRound((u1 * BigInt(base.days) - u0 * BigInt(current.days)) * 100n, u0 * BigInt(current.days)));
  }
  return u0 === 0n ? null : Number(divRound((u1 - u0) * 100n, u0));
}

/** Decision 3: units per day changed ≥ 20% AND units changed ≥ 20 (total units when days are unknown). */
function isLargeUseChange(base: BillFacts, current: BillFacts): boolean {
  if (base.units === null || current.units === null) return false;
  const u0 = toScaledBigInt(base.units, 2);
  const u1 = toScaledBigInt(current.units, 2);
  const unitsDiff = u1 > u0 ? u1 - u0 : u0 - u1;
  if (unitsDiff < BigInt(LIMITS.minimumUnitsChange) * 100n) return false;
  const pct = BigInt(LIMITS.unitsPerDayChangePercent);
  if (base.days && current.days) {
    const cross = u1 * BigInt(base.days) - u0 * BigInt(current.days);
    const abs = cross < 0n ? -cross : cross;
    return abs * 100n >= pct * u0 * BigInt(current.days);
  }
  return unitsDiff * 100n >= pct * u0;
}

function rateClassFor(status: ResidentialStatus | null): TariffRateClass | null {
  return status;
}

function slabLabel(limits: number[], hundredths: bigint): string {
  const i = limits.filter((l) => hundredths > BigInt(l) * 100n).length;
  if (i === 0) return `up to ${limits[0]} units`;
  if (i < limits.length) return `${limits[i - 1] + 1}–${limits[i]} units`;
  return `above ${limits[limits.length - 1]} units`;
}

function versionOn(input: InvestigateInput, categoryId: string, day: DateKey) {
  const t = input.tariff;
  if (!t) return null;
  return (
    t.data.versions.find(
      (v) =>
        v.status === "approved" &&
        v.providerId === t.providerId &&
        v.tariffCategoryId === categoryId &&
        v.effectiveFrom <= day &&
        (v.effectiveTo === null || day < v.effectiveTo),
    ) ?? null
  );
}

function tariffFindings(input: InvestigateInput, base: InvestigatorBill, current: InvestigatorBill): Finding[] {
  const out: Finding[] = [];
  if (base.tariffCategoryId && current.tariffCategoryId && base.tariffCategoryId !== current.tariffCategoryId) {
    out.push({
      code: "category_changed",
      level: "info",
      title: "The tariff category is different",
      detail: "The two bills are saved with different tariff categories, so different rates can apply.",
      nextStep: "Check the tariff printed on both bills, and correct the saved bill if it was typed wrongly.",
    });
  }
  const timeOfUse = [base, current].some((b) => b.registers.some((r) => r.register === "peak" || r.register === "off_peak"));
  const status = input.residentialStatus;
  const t = input.tariff;
  if (t && base.readingDate && current.readingDate) {
    const v0 = versionOn(input, base.tariffCategoryId ?? t.connectionCategoryId, base.readingDate);
    const v1 = versionOn(input, current.tariffCategoryId ?? t.connectionCategoryId, current.readingDate);
    if (v0 && v1 && v0.id !== v1.id) {
      out.push({
        code: "tariff_changed",
        level: "info",
        title: "The tariff changed between these bills",
        detail: `A new approved tariff (${v1.code}) started on ${formatDayKey(v1.effectiveFrom)}. Its rates can differ from the one before (${v0.code}).`,
        nextStep: "See the Tariffs page for the rates of each version.",
      });
    }
    const rateClass = rateClassFor(status);
    if (!timeOfUse && rateClass && base.unitsBilled !== null && current.unitsBilled !== null) {
      const s0 = slabLimits(t.data, { providerId: t.providerId, categoryId: base.tariffCategoryId ?? t.connectionCategoryId, rateClass, day: base.readingDate });
      const s1 = slabLimits(t.data, { providerId: t.providerId, categoryId: current.tariffCategoryId ?? t.connectionCategoryId, rateClass, day: current.readingDate });
      if (s0 && s1 && s0.limits.length && s1.limits.length) {
        const l0 = slabLabel(s0.limits, toScaledBigInt(base.unitsBilled, 2));
        const l1 = slabLabel(s1.limits, toScaledBigInt(current.unitsBilled, 2));
        if (l0 !== l1) {
          out.push({
            code: "slab_changed",
            level: "info",
            title: "The units are in a different slab",
            detail: `The ${monthName(base.billingMonth)} bill was in the slab ${l0}; this bill is in the slab ${l1}. In a higher slab every unit can cost more, so the bill can rise faster than the units.`,
            nextStep: "Compare the energy rate printed on both bills.",
          });
        }
      }
    }
  }
  if (!timeOfUse && current.unitsBilled !== null) {
    const u1 = toScaledBigInt(current.unitsBilled, 2);
    const u0 = base.unitsBilled === null ? null : toScaledBigInt(base.unitsBilled, 2);
    for (const [s, terms, code] of [
      ["protected", TARIFF_TERMS.protected, "protected_limit"],
      ["lifeline", TARIFF_TERMS.lifeline, "lifeline_limit"],
    ] as const) {
      const limit = BigInt(terms.maxUnits) * 100n;
      if (status === s && u1 > limit) {
        const crossed = u0 !== null && u0 <= limit;
        out.push({
          code,
          level: "info",
          title: `This bill is above ${terms.maxUnits} units${crossed ? " for the first time in this comparison" : ""}`,
          detail: `${terms.rule} (${terms.source}). Your connection is saved as ${s}, but this bill's units are above that limit, so ${s} rates may no longer apply.`,
          nextStep: "Check the status printed on this bill and on the next ones, and update your connection if it changed.",
        });
      }
    }
  }
  return out;
}

function compare(input: InvestigateInput, kind: ComparisonKind, base: InvestigatorBill, current: InvestigatorBill, all: readonly InvestigatorBill[]): Comparison {
  const baseFacts = factsFor(base, all);
  const currentFacts = factsFor(current, all);
  const findings: Finding[] = [];
  const missingMonths: MonthKey[] = [];
  if (kind === "previous") {
    for (let m = addMonths(base.billingMonth, 1); m < current.billingMonth; m = addMonths(m, 1)) missingMonths.push(m);
  }
  if (missingMonths.length) {
    findings.push({
      code: "missing_months",
      level: "info",
      title: missingMonths.length === 1 ? `No bill is saved for ${monthName(missingMonths[0])}` : `No bills are saved for ${missingMonths.length} months in between`,
      detail: "So this compares with an older bill, and the number of billing days cannot be worked out for this bill.",
      nextStep: `Add the ${monthName(missingMonths[0])} bill for a full comparison.`,
    });
  }
  const unitsChange =
    base.unitsBilled !== null && current.unitsBilled !== null
      ? scaledToDecimal(toScaledBigInt(current.unitsBilled, 2) - toScaledBigInt(base.unitsBilled, 2), 2)
      : null;
  const daysChange = baseFacts.days && currentFacts.days ? currentFacts.days - baseFacts.days : null;
  const pct = percentChange(baseFacts, currentFacts);
  if (isLargeUseChange(baseFacts, currentFacts)) {
    const perDay = Boolean(baseFacts.days && currentFacts.days);
    const up = (pct ?? 1) > 0;
    findings.push({
      code: "use_change",
      level: "worth_checking",
      title: perDay
        ? `Units per day ${up ? "rose" : "fell"} by ${pct === null ? "a lot" : `${Math.abs(pct)}%`}`
        : `Units ${up ? "rose" : "fell"} by ${pct === null ? "a lot" : `${Math.abs(pct)}%`}`,
      detail: perDay
        ? `${fmtUnits(baseFacts.unitsPerDay!)} units a day in ${monthName(base.billingMonth)}, ${fmtUnits(currentFacts.unitsPerDay!)} units a day now (${fmtUnits(unitsChange!)} ${unitsChange!.startsWith("-") ? "fewer" : "more"} units in total).`
        : `${fmtUnits(base.unitsBilled!)} units in ${monthName(base.billingMonth)}, ${fmtUnits(current.unitsBilled!)} units now. The billing days are not known, so this compares total units.`,
      nextStep: up
        ? "Read your meter for a few days to see whether daily use is still higher, and compare the readings printed on the bill with your meter."
        : "Compare the readings printed on the bill with your meter. A much lower bill is sometimes followed by a higher one.",
    });
  }
  if (daysChange !== null && Math.abs(daysChange) >= LIMITS.billingDaysDifference) {
    findings.push({
      code: "days_change",
      level: "worth_checking",
      title: `This bill covers ${Math.abs(daysChange)} ${daysChange > 0 ? "more" : "fewer"} days`,
      detail: `${currentFacts.days} days now, ${baseFacts.days} days in ${monthName(base.billingMonth)}. More days means more units even with the same daily use.`,
      nextStep: "Check the reading dates printed on both bills.",
    });
  }
  // A charge type on one bill but not the other (often a line that was not entered).
  const types = (b: InvestigatorBill) => new Set(b.lineItems.map((li) => li.type));
  const t0 = types(base);
  const t1 = types(current);
  if (baseFacts.hasEnergyLine && currentFacts.hasEnergyLine) {
    for (const type of ["fixed_charges", "fpa", "quarterly_adjustment", "taxes"] as const) {
      if (t0.has(type) !== t1.has(type)) {
        const where = t0.has(type) ? "this bill" : `the ${monthName(base.billingMonth)} bill`;
        findings.push({
          code: "line_type_missing",
          level: "info",
          title: "A charge appears on only one bill",
          detail: `${where[0].toUpperCase()}${where.slice(1)} has no ${LINE_TYPE_WORDS[type]} line, so that part of the change may only be a line that was not entered.`,
          nextStep: "Check both bills and add the line if it was left out.",
        });
      }
    }
  }
  if (meterReplacedIn(input, baseFacts.periodStart, base.readingDate)) {
    findings.push({
      code: "meter_replaced",
      level: "info",
      title: `The meter was replaced during the ${monthName(base.billingMonth)} bill`,
      detail: "That bill's units may cover only part of its period, or start again from the new meter, so the comparison with it can look larger than the real change.",
      nextStep: `Check the ${monthName(base.billingMonth)} bill's readings for the old and the new meter.`,
    });
  }
  findings.push(...tariffFindings(input, base, current));
  return {
    kind,
    base: baseFacts,
    current: currentFacts,
    missingMonths,
    unitsPerDayChangePercent: baseFacts.days && currentFacts.days ? pct : null,
    unitsChange,
    daysChange,
    unitsSplit: splitUnits(splitBill(base, baseFacts), splitBill(current, currentFacts)),
    money: splitMoney(splitBill(base, baseFacts), splitBill(current, currentFacts)),
    findings,
  };
}

const LINE_TYPE_WORDS: Record<"fixed_charges" | "fpa" | "quarterly_adjustment" | "taxes", string> = {
  fixed_charges: "fixed charge",
  fpa: "fuel adjustment",
  quarterly_adjustment: "quarterly adjustment",
  taxes: "tax",
};

/** Investigates one bill. Null when the bill is not among the given bills. */
export function investigate(input: InvestigateInput): Investigation | null {
  const bill = input.bills.find((b) => b.id === input.billId);
  if (!bill) return null;
  const earlierBills = input.bills.filter((b) => b.billingMonth < bill.billingMonth).sort((a, b) => b.billingMonth.localeCompare(a.billingMonth));
  const previous = earlierBills[0] ?? null;
  const lastYear = input.bills.find((b) => b.billingMonth === addMonths(bill.billingMonth, -12)) ?? null;
  const facts = factsFor(bill, input.bills);
  const comparisons: Comparison[] = [];
  if (previous) comparisons.push(compare(input, "previous", previous, bill, input.bills));
  if (lastYear && lastYear.id !== previous?.id) comparisons.push(compare(input, "same_month_last_year", lastYear, bill, input.bills));
  const findings = billFindings(input, bill, facts, previous);
  return {
    bill: facts,
    findings,
    comparisons,
    worthChecking: findings.some((f) => f.level === "worth_checking") || comparisons.some((c) => c.findings.some((f) => f.level === "worth_checking")),
  };
}
