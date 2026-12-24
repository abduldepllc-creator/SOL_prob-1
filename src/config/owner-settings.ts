/**
 * The owner's own limits (Phase 4 decisions, 2026-12-24), all in one place.
 *
 * THESE ARE THE OWNER'S CHOICES, NOT OFFICIAL RULES. They decide when the app
 * says "worth checking" or shows an alert. Official limits from the tariff
 * terms (the 200-unit protected limit, the 100-unit lifeline limit) are not
 * here: they live with their sources in src/domain/investigator/tariff-terms.ts.
 *
 * Change a number here and every screen and test follows. Recorded in
 * docs/phase-4-plan.md ("Owner decisions").
 */
export const OWNER_SETTINGS = {
  /** Bill investigator (decision 3). */
  investigator: {
    /** Units per day changed by at least this percent… */
    unitsPerDayChangePercent: 20,
    /** …AND the bill's total units changed by at least this many units. */
    minimumUnitsChange: 20,
    /** Billing days differ by at least this many days. */
    billingDaysDifference: 3,
    /** Any estimated or missing reading is always worth checking (no number). */
  },
  /** In-app alerts (decisions 5 and 6). Used from Phase 4C; recorded now so all limits stay together. */
  alerts: {
    /** Days before the next reading date or the bill's due date. */
    daysBefore: 3,
    /** Units per day this cycle above the earlier average by at least this percent. */
    increasePercent: 20,
    /** Within this percent below a slab limit, the 200-unit protected limit or the lifeline limit. */
    nearLimitPercent: 10,
    /** A dismissed alert comes back at most this many times, and only if the situation gets worse. */
    maxReturnsAfterDismiss: 1,
  },
} as const;
