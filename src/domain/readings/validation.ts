import { registersForMeteringMode, type MeterRegisterKind } from "@/domain/connections/types";
import { toScaledBigInt } from "@/domain/shared/decimal";
import { MS_PER_DAY, toDateKey } from "@/domain/shared/time";

import {
  DIAL_DIGITS_MAX,
  DIAL_DIGITS_MIN,
  READING_SCALE,
  UNITS_SCALE,
  type MeterForUsage,
  type ReadingForUsage,
  type ReadingValue,
} from "./types";
import {
  currentReadings,
  divRound,
  effectiveReadings,
  isUnusualIncrease,
  MIN_AVERAGE_INTERVAL_MS,
  registerDifference,
  scaledToDecimal,
  type UsageInterval,
} from "./usage";

/**
 * Checks a new (or correcting) reading against the meter's existing history.
 * Pure: the service turns the result into user-facing errors and choices.
 */

export type ReadingErrorCode =
  | "future"
  | "duplicate_time"
  | "before_meter_installed"
  | "after_meter_removed"
  | "registers_mismatch"
  | "higher_than_next"
  | "invalid_rollover";

export interface ReadingError {
  code: ReadingErrorCode;
  message: string;
  register?: MeterRegisterKind;
}

export interface ReadingCheck {
  errors: ReadingError[];
  /**
   * Registers whose value is below the previous confirmed reading (and not
   * marked as a rollover). Normal confirmation is blocked; the user chooses
   * between fixing a typo, a meter replacement, or a rollover.
   */
  lowerThanPrevious: MeterRegisterKind[];
  previous: ReadingForUsage | null;
  next: ReadingForUsage | null;
  /** Units since the previous reading (6 dp), when computable. */
  unitsSincePrevious: string | null;
  /** Unusually high daily average compared with recent intervals. Review, never block. */
  unusual: boolean;
}

export interface CandidateReading {
  readAt: string;
  values: ReadingValue[];
  /** Id of the reading being corrected (excluded from comparisons). */
  supersedesId?: string | null;
}

const REGISTER_NAMES: Record<MeterRegisterKind, string> = {
  total: "total",
  peak: "peak",
  off_peak: "off-peak",
  import: "import",
  export: "export",
};

/** Allow small clock differences between the phone and the server. */
export const FUTURE_TOLERANCE_MS = 5 * 60_000;

export function checkReading(input: {
  meter: MeterForUsage;
  /** All readings of this meter (any status, including superseded ones). */
  meterReadings: readonly ReadingForUsage[];
  candidate: CandidateReading;
  now: number;
  /** Recent intervals of the connection, for the unusual-change check. */
  recentIntervals?: readonly UsageInterval[];
}): ReadingCheck {
  const { meter, candidate, now } = input;
  const errors: ReadingError[] = [];
  const at = Date.parse(candidate.readAt);
  const others = input.meterReadings.filter((r) => r.id !== candidate.supersedesId);

  if (at > now + FUTURE_TOLERANCE_MS) {
    errors.push({ code: "future", message: "The reading date and time cannot be in the future." });
  }
  if (currentReadings(input.meterReadings).some((r) => r.id !== candidate.supersedesId && Date.parse(r.readAt) === at)) {
    errors.push({
      code: "duplicate_time",
      message: "This meter already has a reading at exactly this date and time. Change the time or correct that reading instead.",
    });
  }
  const day = toDateKey(at);
  if (meter.installedAt && day < meter.installedAt) {
    errors.push({ code: "before_meter_installed", message: `This meter was installed on ${meter.installedAt}; the reading cannot be earlier.` });
  }
  if (meter.removedAt && day > meter.removedAt) {
    errors.push({ code: "after_meter_removed", message: `This meter was removed on ${meter.removedAt}; the reading cannot be later.` });
  }

  const expected = registersForMeteringMode(meter.meteringMode);
  const given = candidate.values.map((v) => v.register);
  if (expected.length !== given.length || expected.some((r) => !given.includes(r))) {
    errors.push({
      code: "registers_mismatch",
      message: `This meter needs exactly these values: ${expected.map((r) => REGISTER_NAMES[r]).join(", ")}.`,
    });
  }

  const effective = effectiveReadings(others);
  const previous = [...effective].reverse().find((r) => Date.parse(r.readAt) < at) ?? null;
  const next = effective.find((r) => Date.parse(r.readAt) > at) ?? null;

  const lowerThanPrevious: MeterRegisterKind[] = [];
  for (const value of candidate.values) {
    const name = REGISTER_NAMES[value.register];
    const current = toScaledBigInt(value.value, READING_SCALE);
    const before = previous?.values.find((v) => v.register === value.register);

    if (value.rolledOver) {
      const digits = value.dialDigits ?? 0;
      const valid =
        before !== undefined &&
        Number.isInteger(digits) &&
        digits >= DIAL_DIGITS_MIN &&
        digits <= DIAL_DIGITS_MAX &&
        current < toScaledBigInt(before.value, READING_SCALE) &&
        toScaledBigInt(before.value, READING_SCALE) < 10n ** BigInt(digits + READING_SCALE);
      if (!valid) {
        errors.push({
          code: "invalid_rollover",
          register: value.register,
          message: `A rollover on the ${name} register needs a lower value than the previous reading and the number of digits on the dial (${DIAL_DIGITS_MIN}–${DIAL_DIGITS_MAX}).`,
        });
      }
    } else if (before && current < toScaledBigInt(before.value, READING_SCALE)) {
      lowerThanPrevious.push(value.register);
    }

    const after = next?.values.find((v) => v.register === value.register);
    if (after && !after.rolledOver && current > toScaledBigInt(after.value, READING_SCALE)) {
      errors.push({
        code: "higher_than_next",
        register: value.register,
        message: `The ${name} value is higher than a later confirmed reading (${after.value}). Check the date or the value, or correct the later reading.`,
      });
    }
  }

  // Units and unusual-change check against the previous reading.
  let unitsSincePrevious: string | null = null;
  let unusual = false;
  if (previous && lowerThanPrevious.length === 0 && errors.length === 0) {
    const multiplier = toScaledBigInt(meter.multiplier, 4);
    let total = 0n;
    let comparable = false;
    for (const value of candidate.values) {
      const before = previous.values.find((v) => v.register === value.register);
      const diff = before ? registerDifference(before, value) : null;
      if (diff !== null) {
        total += diff * multiplier;
        comparable = true;
      }
    }
    if (comparable) {
      unitsSincePrevious = scaledToDecimal(total, UNITS_SCALE);
      const elapsed = at - Date.parse(previous.readAt);
      const averages = (input.recentIntervals ?? [])
        .filter((i) => i.dailyAverage !== null)
        .slice(-6)
        .map((i) => toScaledBigInt(i.dailyAverage!, UNITS_SCALE))
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      if (elapsed >= MIN_AVERAGE_INTERVAL_MS && averages.length >= 2) {
        const mid = Math.floor(averages.length / 2);
        const baseline = averages.length % 2 ? averages[mid] : (averages[mid - 1] + averages[mid]) / 2n;
        unusual = isUnusualIncrease(divRound(total * BigInt(MS_PER_DAY), BigInt(elapsed)), baseline);
      }
    }
  }

  return { errors, lowerThanPrevious, previous, next, unitsSincePrevious, unusual };
}
