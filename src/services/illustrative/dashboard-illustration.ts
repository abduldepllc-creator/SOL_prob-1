import { toPaisa, type Paisa } from "@/domain/shared/money";

/**
 * ILLUSTRATIVE DASHBOARD CONTENT — NOT REAL DATA.
 *
 * Phase 1 has no meter readings, bills or tariff engine, so the dashboard
 * shows a fixed, clearly-labelled example of what BijliWise will display.
 * These numbers are not derived from any user's meter, bill or any official
 * tariff, and must always be rendered with an "Illustrative" label.
 *
 * Replaced by real calculations in later phases (readings, forecasts, budgets).
 */

export interface IllustrativeDay {
  day: number;
  /** Whole kWh units for the day. */
  units: number;
  /** True for days after "today" in the illustrative cycle. */
  projected: boolean;
}

export interface DashboardIllustration {
  kind: "illustrative";
  disclaimer: string;
  cycleLength: number;
  dayOfCycle: number;
  unitsSoFar: number;
  /** Tenths of a kWh, to avoid floating-point display artefacts. */
  dailyAverageTenths: number;
  projectedUnits: { low: number; expected: number; high: number };
  estimatedBill: { low: Paisa; expected: Paisa; high: Paisa };
  days: IllustrativeDay[];
}

export const ILLUSTRATION_DISCLAIMER =
  "Illustrative example only — not based on your meter, your bill or any official tariff.";

// A fixed, hand-written usage pattern (kWh per day) for a 30-day example cycle.
const EXAMPLE_PATTERN = [
  11, 12, 10, 13, 15, 16, 12, 11, 12, 14, 13, 16, 17, 13, 12, 14, 15, 18,
  14, 13, 15, 16, 18, 19, 15, 14, 16, 17, 19, 20,
];

export function getDashboardIllustration(): DashboardIllustration {
  const cycleLength = EXAMPLE_PATTERN.length;
  const dayOfCycle = 18;
  const days = EXAMPLE_PATTERN.map((units, index) => ({
    day: index + 1,
    units,
    projected: index + 1 > dayOfCycle,
  }));
  const unitsSoFar = days.filter((d) => !d.projected).reduce((sum, d) => sum + d.units, 0);
  const expected = days.reduce((sum, d) => sum + d.units, 0);

  return {
    kind: "illustrative",
    disclaimer: ILLUSTRATION_DISCLAIMER,
    cycleLength,
    dayOfCycle,
    unitsSoFar,
    dailyAverageTenths: Math.round((unitsSoFar * 10) / dayOfCycle),
    projectedUnits: { low: expected - 28, expected, high: expected + 31 },
    estimatedBill: {
      low: toPaisa(8_900_00),
      expected: toPaisa(9_750_00),
      high: toPaisa(10_600_00),
    },
    days,
  };
}
