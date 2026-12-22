import { toScaledBigInt } from "@/domain/shared/decimal";
import { formatPaisa, toPaisa } from "@/domain/shared/money";
import { formatUnits, scaledToDecimal } from "@/domain/readings/usage";
import { READING_SCALE, UNITS_SCALE } from "@/domain/readings/types";

import type { BillLineItem, BillRegisterReading } from "./types";

/**
 * Consistency checks on what the user entered. They produce WARNINGS only:
 * saving is always allowed, and the wording never claims the provider made a
 * mistake — a mismatch is far more often a typo or a value we could not read.
 */

export type BillWarningCode =
  | "units_mismatch"
  | "readings_decrease"
  | "line_items_total_mismatch"
  | "after_due_lower"
  | "due_before_issue";

export interface BillWarning {
  code: BillWarningCode;
  message: string;
}

/** Totals may differ by rounding on the printed bill; tolerate up to Rs 1. */
export const LINE_ITEM_TOLERANCE_PAISA = 100;

export function reconcileBill(input: {
  registers: readonly BillRegisterReading[];
  unitsBilled: string | null;
  /** Multiplier of the meter for this bill period (4 dp string). */
  multiplier: string;
  amountPayablePaisa: number;
  amountAfterDueDatePaisa: number | null;
  lineItems: readonly Pick<BillLineItem, "amountPaisa">[];
  issueDate: string | null;
  dueDate: string | null;
}): BillWarning[] {
  const warnings: BillWarning[] = [];

  // Units: sum over registers of (current - previous) × multiplier.
  let readingsUnits = 0n;
  let complete = input.registers.length > 0;
  for (const r of input.registers) {
    if (r.previousReading === null || r.currentReading === null) {
      complete = false;
      continue;
    }
    const diff = toScaledBigInt(r.currentReading, READING_SCALE) - toScaledBigInt(r.previousReading, READING_SCALE);
    if (diff < 0n) {
      complete = false;
      warnings.push({
        code: "readings_decrease",
        message: `The current ${r.register.replace("_", "-")} reading is lower than the previous one. Please check both values (a meter change or rollover can also cause this).`,
      });
      continue;
    }
    readingsUnits += diff * toScaledBigInt(input.multiplier, 4);
  }
  if (complete && input.unitsBilled !== null) {
    const billed = toScaledBigInt(input.unitsBilled, READING_SCALE) * 10_000n; // to 6 dp
    if (billed !== readingsUnits) {
      warnings.push({
        code: "units_mismatch",
        message:
          `The units entered (${formatUnits(scaledToDecimal(billed, UNITS_SCALE))}) differ from the readings ` +
          `(${formatUnits(scaledToDecimal(readingsUnits, UNITS_SCALE))} using multiplier ${input.multiplier.replace(/\.?0+$/, "")}). ` +
          "Please double-check what was entered; bills can also include adjustments that explain a difference.",
      });
    }
  }

  if (input.lineItems.length > 0) {
    const sum = input.lineItems.reduce((total, item) => total + item.amountPaisa, 0);
    if (Math.abs(sum - input.amountPayablePaisa) > LINE_ITEM_TOLERANCE_PAISA) {
      warnings.push({
        code: "line_items_total_mismatch",
        message:
          `The charges entered add up to ${formatPaisa(toPaisa(sum), { showPaisa: true })}, but the amount payable is ` +
          `${formatPaisa(toPaisa(input.amountPayablePaisa), { showPaisa: true })}. Some charges may be missing or mistyped.`,
      });
    }
  }

  if (input.amountAfterDueDatePaisa !== null && input.amountAfterDueDatePaisa < input.amountPayablePaisa) {
    warnings.push({
      code: "after_due_lower",
      message: "The amount after the due date is lower than the amount payable. Please check that the two amounts are not swapped.",
    });
  }

  if (input.issueDate && input.dueDate && input.dueDate < input.issueDate) {
    warnings.push({ code: "due_before_issue", message: "The due date is before the issue date. Please check both dates." });
  }

  return warnings;
}
