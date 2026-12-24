/**
 * Unit budget for one billing cycle (pure). Phase 3.
 *
 * Units only. Rupee budgets stay off: the estimate leaves out charges that are
 * not confirmed, so a rupee budget would mislead.
 *
 * "Daily units to stay within budget" = (budget − used so far) ÷ days left.
 * When the budget can no longer be met, say so kindly and give the closest
 * realistic target: the low forecast (or the units already used, when no
 * forecast is available), rounded up to a whole unit.
 */

export interface BudgetInput {
  budgetUnits: number;
  unitsSoFar: number;
  daysMeasured: number;
  /** Days from the latest reading to the next reading date. */
  daysLeft: number;
  /** Units forecast for the whole cycle; null when there is too little data. */
  forecast: { low: number; likely: number; high: number } | null;
}

export type BudgetState =
  /** Even the high forecast is within the budget. */
  | "on_track"
  /** The likely forecast is within, the high forecast is not. */
  | "may_go_over"
  /** The likely forecast is over; the low forecast is still within. */
  | "likely_over"
  /** Even the low forecast is over: the budget can no longer be met this cycle. */
  | "cannot_meet"
  /** More units are already used than the budget. */
  | "exceeded"
  /** The cycle has ended (no days left) within the budget. */
  | "met"
  /** Within budget so far; not enough data for a forecast yet. */
  | "no_forecast";

export interface BudgetStatus {
  state: BudgetState;
  budgetUnits: number;
  usedSoFar: number;
  /** Units left in the budget (0 when none are left). */
  remaining: number;
  daysLeft: number;
  /** Units a day so far in this cycle. */
  usedPerDay: number;
  /** Units a day for the days left to stay within the budget; null when no days are left or it can no longer be met. */
  dailyAllowance: number | null;
  /** Closest realistic target for this cycle when the budget can no longer be met. */
  closestTarget: number | null;
  /** Short, kind, plain-language summary. */
  headline: string;
  detail: string;
}

const units = (n: number) => `${Math.round(n).toLocaleString("en-PK")} units`;
const perDay = (n: number) => `${(Math.round(n * 10) / 10).toLocaleString("en-PK", { maximumFractionDigits: 1 })} units a day`;

export function budgetStatus(input: BudgetInput): BudgetStatus {
  const { budgetUnits: budget, unitsSoFar: used, daysLeft, forecast } = input;
  const usedPerDay = input.daysMeasured > 0 ? used / input.daysMeasured : 0;
  const remaining = Math.max(0, budget - used);
  const base = { budgetUnits: budget, usedSoFar: used, remaining, daysLeft, usedPerDay };
  const allowance = daysLeft > 0 && used < budget ? (budget - used) / daysLeft : null;

  if (daysLeft <= 0) {
    return used <= budget
      ? { ...base, state: "met", dailyAllowance: null, closestTarget: null, headline: "Budget met for this cycle.", detail: `This cycle used ${units(used)} of your ${units(budget)}.` }
      : {
          ...base,
          state: "exceeded",
          dailyAllowance: null,
          closestTarget: null,
          headline: "This cycle went over the budget.",
          detail: `It used ${units(used)}, ${units(used - budget)} more than your ${units(budget)}. Your budget starts again with the next cycle.`,
        };
  }

  if (used > budget) {
    const target = Math.ceil(Math.max(used, forecast?.low ?? used));
    return {
      ...base,
      state: "exceeded",
      dailyAllowance: null,
      closestTarget: target,
      headline: "This budget can’t be met this cycle.",
      detail:
        `${units(used)} are already used, more than your budget of ${units(budget)}. That happens, and it is useful to know early. ` +
        `The closest realistic target for this cycle is about ${units(target)}${forecast ? " (your low forecast)" : " (what is already used)"}. Your budget starts again with the next cycle.`,
    };
  }

  if (!forecast) {
    return {
      ...base,
      state: "no_forecast",
      dailyAllowance: allowance,
      closestTarget: null,
      headline: `${units(remaining)} left in your budget.`,
      detail: `To stay within ${units(budget)}, use about ${perDay(allowance!)} for the ${daysLeft} days left (so far: ${perDay(usedPerDay)}). A forecast appears once there is enough data.`,
    };
  }

  if (forecast.low > budget) {
    const target = Math.ceil(forecast.low);
    return {
      ...base,
      state: "cannot_meet",
      dailyAllowance: null,
      closestTarget: target,
      headline: "This budget is out of reach for this cycle.",
      detail:
        `Even the low forecast is ${units(forecast.low)}, above your ${units(budget)}: staying within it would need about ${perDay(allowance!)} for the ${daysLeft} days left, ` +
        `against ${perDay(usedPerDay)} so far. The closest realistic target for this cycle is about ${units(target)}. Your budget starts again with the next cycle.`,
    };
  }

  const stay = `To stay within ${units(budget)}, use about ${perDay(allowance!)} for the ${daysLeft} days left (so far: ${perDay(usedPerDay)}).`;
  if (forecast.likely > budget) {
    return { ...base, state: "likely_over", dailyAllowance: allowance, closestTarget: null, headline: `Likely over budget: about ${units(forecast.likely)}.`, detail: stay };
  }
  if (forecast.high > budget) {
    return {
      ...base,
      state: "may_go_over",
      dailyAllowance: allowance,
      closestTarget: null,
      headline: "Likely within budget, but it could go over.",
      detail: `The likely forecast is ${units(forecast.likely)}; the high forecast is ${units(forecast.high)}. ${stay}`,
    };
  }
  return {
    ...base,
    state: "on_track",
    dailyAllowance: allowance,
    closestTarget: null,
    headline: "On track: within budget.",
    detail: `Even the high forecast (${units(forecast.high)}) is within ${units(budget)}. ${stay}`,
  };
}
