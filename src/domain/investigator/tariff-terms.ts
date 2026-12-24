/**
 * Official limits from the tariff terms, with their sources. These are NOT
 * owner settings (those are in src/config/owner-settings.ts). The quotes are
 * recorded in docs/tariff-review-2026.md (S.R.O. 46(I)/2026, Annex-V, p44).
 */
export const TARIFF_TERMS = {
  protected: {
    maxUnits: "200",
    source: "S.R.O. 46(I)/2026, Annex-V",
    rule: "Protected status is for homes using 200 units or less a month, every month for the past 6 months.",
  },
  lifeline: {
    maxUnits: "100",
    source: "S.R.O. 46(I)/2026, Annex-V",
    rule: "Lifeline status is for single-phase homes up to 1 kW using 100 units or less, this month and in each of the last 12 months.",
  },
} as const;
