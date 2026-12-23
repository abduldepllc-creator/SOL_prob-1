import type { ResidentialStatus } from "@/domain/connections/types";
import type { TariffSlabMethod } from "@/domain/tariffs/types";

/**
 * Neutral notes when a forecast is near a slab limit (pure). Information only:
 * no advice on how to use electricity.
 */

export interface SlabLimits {
  /** Upper limits (units) of the slabs below the top one, ascending. */
  limits: number[];
  method: TariffSlabMethod;
}

export interface ForecastRange {
  low: number;
  likely: number;
  high: number;
}

/** Protected status covers up to this many units a month (tariff terms, Annex-V A-1). */
export const PROTECTED_LIMIT = 200;
/** Lifeline covers up to this many units a month. */
export const LIFELINE_LIMIT = 100;
/** "Near" = within 10% (at least 10 units) below a limit. */
const near = (value: number, limit: number) => value <= limit && value >= limit - Math.max(10, limit * 0.1);

export function forecastWarnings(range: ForecastRange, status: ResidentialStatus | null, slabs: SlabLimits | null): string[] {
  const out: string[] = [];
  const text = `Your forecast is ${range.low}–${range.high} units (likely ${range.likely})`;

  if (status === "protected" && (range.high > PROTECTED_LIMIT || near(range.likely, PROTECTED_LIMIT))) {
    out.push(
      `${text}. Protected status covers up to ${PROTECTED_LIMIT} units a month. Above ${PROTECTED_LIMIT} units, this estimate uses unprotected rates, ` +
        `so the charges can be noticeably higher.`,
    );
  }
  if (status === "lifeline" && (range.high > LIFELINE_LIMIT || near(range.likely, LIFELINE_LIMIT))) {
    out.push(`${text}. Lifeline status covers up to ${LIFELINE_LIMIT} units a month; above that, no estimate is shown.`);
  }
  if (slabs) {
    const crossing = slabs.limits.filter((limit) => !(status === "protected" && limit >= PROTECTED_LIMIT) && ((range.low <= limit && limit < range.high) || near(range.likely, limit)));
    for (const limit of crossing.slice(0, 2)) {
      const effect =
        slabs.method === "whole_slab"
          ? `all the cycle’s units are charged at the next slab’s rate`
          : `the units above ${limit} are charged at the next slab’s rate`;
      out.push(`${text}. The next slab starts above ${limit} units; with this tariff, above ${limit} units ${effect}.`);
    }
  }
  return out;
}
