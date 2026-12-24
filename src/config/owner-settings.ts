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
    /** Your own reading and the bill's reading on the same date differ by MORE than this many units (Part A, 2026-12-25). */
    ownReadingDifferenceUnits: 5,
    /**
     * Always worth checking, with no number: an estimated or missing reading, and a starting reading different from
     * the last bill's final reading (not after a meter replacement, nor when the previous month's bill is missing).
     */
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
    /**
     * A "due date has passed" alert is hidden from this many days after the due date (recorded 2026-12-25): with
     * 14, a bill due on 8 December shows it up to 21 December and not from 22 December.
     */
    hidePassedDueAfterDays: 14,
    /**
     * Forecast update alert (recorded 2026-12-25): the likely forecast changed by at least `percent` AND at least
     * `minimumUnits` units, or moved into another slab; shown at most once every `atMostEveryDays` days.
     */
    forecastChange: { percent: 10, minimumUnits: 20, orNewSlab: true, atMostEveryDays: 7 },
  },
} as const;
