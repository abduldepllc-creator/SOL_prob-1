import type { BillLineItem, BillLineItemType } from "@/domain/bills/types";
import { toScaledBigInt } from "@/domain/shared/decimal";
import { divRound, scaledToDecimal } from "@/domain/readings/usage";

/**
 * Splits the change between two bills into parts that add up EXACTLY to the
 * change in the amount payable, in paisa. Pure; no tariff rates are used.
 *
 * Calculation order (it matters, because each step is priced on what the
 * steps before it left over):
 *
 *   E0, E1 = energy charges on the earlier and the chosen bill (sum of the
 *            "energy" lines); U0, U1 = billed units; D0, D1 = billing days.
 *   Q      = E0 × U1 ÷ U0, rounded to the paisa: this bill's units at the
 *            earlier bill's own average price per unit.
 *   1. Billing days = E0 × (D1 − D0) ÷ D0, rounded to the paisa: the earlier
 *      bill's energy charge per day, times the extra (or fewer) days.
 *      0 when either bill's days are unknown (then step 2 includes it).
 *   2. Units        = Q − E0 − (1): using more or less electricity per day.
 *   3. Slab or rate = E1 − Q: what a change in the average price per unit
 *      explains (a higher or lower slab, protected status, a new tariff).
 *   4. Fixed charge, 5. fuel and quarterly adjustments, 6. taxes, 7. other
 *      charges, 8. arrears and credits: the change in those lines.
 *   9. Not explained = the change in the amount payable minus 1–8. This is
 *      everything the lines entered do not account for. It is always shown.
 *
 * Rounding is half away from zero, once per part (steps 1 and Q). Steps 2, 3
 * and 9 are differences, so the parts always add up exactly.
 *
 * Without an energy line on both bills (or units on both bills, with units on
 * the earlier one above zero) the money cannot be split: the whole change is
 * "not explained" and only the units and days are explained, in units.
 */

export const SPLIT_PARTS = [
  "billing_days",
  "units",
  "slab_or_rate",
  "fixed_charges",
  "adjustments",
  "taxes",
  "other_charges",
  "arrears_and_credits",
  "not_explained",
] as const;
export type SplitPart = (typeof SPLIT_PARTS)[number];

/** Which line types each money part sums. Energy is split by steps 1–3. */
const LINE_PARTS: Record<Exclude<BillLineItemType, "energy">, Exclude<SplitPart, "billing_days" | "units" | "slab_or_rate" | "not_explained">> = {
  fixed_charges: "fixed_charges",
  fpa: "adjustments",
  quarterly_adjustment: "adjustments",
  taxes: "taxes",
  other: "other_charges",
  arrears: "arrears_and_credits",
  credit: "arrears_and_credits",
};

export interface SplitBill {
  /** numeric(12,2) string, or null when not entered. */
  unitsBilled: string | null;
  /** Billing days, or null when unknown. */
  days: number | null;
  amountPayablePaisa: number;
  lineItems: readonly Pick<BillLineItem, "type" | "amountPaisa">[];
}

export type SplitLimit =
  /** An energy line is missing on one or both bills. */
  | "no_energy_line"
  /** Units are missing on one or both bills, or the earlier bill has 0 units. */
  | "no_units";

export interface MoneySplit {
  /** full: every part is worked out. units_and_days_only: the money is all "not explained". */
  mode: "full" | "units_and_days_only";
  limit: SplitLimit | null;
  totalChangePaisa: number;
  /** In SPLIT_PARTS order; always all nine. Their sum equals totalChangePaisa. */
  parts: { part: SplitPart; amountPaisa: number }[];
  /** True when the days were unknown, so "units" includes any effect of a different number of days. */
  daysIncludedInUnits: boolean;
}

export interface UnitsSplit {
  /** Units change, 2 decimals. */
  change: string;
  /** Part of the change from the different number of days, at the earlier bill's units per day (2 dp, rounded). */
  fromDays: string;
  /** The rest: using more or less per day. fromDays + fromUse = change exactly. */
  fromUse: string;
}

const hundredths = (units: string) => toScaledBigInt(units, 2);
const sumLines = (bill: SplitBill, type: BillLineItemType) =>
  bill.lineItems.filter((li) => li.type === type).reduce((s, li) => s + li.amountPaisa, 0);

/** The units change split into days and use; null when units or days are unknown on either bill, or D0 = 0. */
export function splitUnits(before: SplitBill, after: SplitBill): UnitsSplit | null {
  if (before.unitsBilled === null || after.unitsBilled === null || !before.days || !after.days) return null;
  const u0 = hundredths(before.unitsBilled);
  const u1 = hundredths(after.unitsBilled);
  const fromDays = divRound(u0 * BigInt(after.days - before.days), BigInt(before.days));
  return {
    change: scaledToDecimal(u1 - u0, 2),
    fromDays: scaledToDecimal(fromDays, 2),
    fromUse: scaledToDecimal(u1 - u0 - fromDays, 2),
  };
}

export function splitMoney(before: SplitBill, after: SplitBill): MoneySplit {
  const totalChangePaisa = after.amountPayablePaisa - before.amountPayablePaisa;
  const amounts = new Map<SplitPart, number>(SPLIT_PARTS.map((p) => [p, 0]));
  const result = (mode: MoneySplit["mode"], limit: SplitLimit | null, daysIncludedInUnits: boolean): MoneySplit => {
    const explained = SPLIT_PARTS.filter((p) => p !== "not_explained").reduce((s, p) => s + amounts.get(p)!, 0);
    amounts.set("not_explained", totalChangePaisa - explained);
    return { mode, limit, totalChangePaisa, parts: SPLIT_PARTS.map((part) => ({ part, amountPaisa: amounts.get(part)! })), daysIncludedInUnits };
  };

  const hasEnergy = (b: SplitBill) => b.lineItems.some((li) => li.type === "energy");
  if (!hasEnergy(before) || !hasEnergy(after)) return result("units_and_days_only", "no_energy_line", false);
  if (before.unitsBilled === null || after.unitsBilled === null || hundredths(before.unitsBilled) <= 0n) {
    return result("units_and_days_only", "no_units", false);
  }

  const e0 = BigInt(sumLines(before, "energy"));
  const e1 = BigInt(sumLines(after, "energy"));
  const u0 = hundredths(before.unitsBilled);
  const u1 = hundredths(after.unitsBilled);
  const q = divRound(e0 * u1, u0);
  const daysKnown = Boolean(before.days && after.days);
  const days = daysKnown ? divRound(e0 * BigInt(after.days! - before.days!), BigInt(before.days!)) : 0n;
  amounts.set("billing_days", Number(days));
  amounts.set("units", Number(q - e0 - days));
  amounts.set("slab_or_rate", Number(e1 - q));
  for (const [type, part] of Object.entries(LINE_PARTS) as [Exclude<BillLineItemType, "energy">, SplitPart][]) {
    amounts.set(part, amounts.get(part)! + sumLines(after, type) - sumLines(before, type));
  }
  return result("full", null, !daysKnown);
}
