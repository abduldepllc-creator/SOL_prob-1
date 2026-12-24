/**
 * Time-of-use peak hours, for DISPLAY ONLY (information next to the simulator's hours boxes; never advice, never
 * used to price anything). Copied from the sourced findings in docs/tariff-review-2026.md §0b, rows "Peak hours
 * (XWDISCOs)" and "Peak hours (K-Electric)". They are not tariff rows: the approved tariff data has no
 * tariff_peak_periods yet (Phase 5 can load them with their sources).
 */

const K_ELECTRIC_PROVIDER_ID = "b1000000-0000-4000-8000-000000000002";

/** The 11 distribution companies covered by S.R.O. 41–51(I)/2026, Annex-V Part-I item 10. */
const XWDISCO_PROVIDER_IDS = new Set([
  "b1000000-0000-4000-8000-000000000001", // LESCO
  "b1000000-0000-4000-8000-000000000003", // FESCO
  "b1000000-0000-4000-8000-000000000004", // IESCO
  "b1000000-0000-4000-8000-000000000005", // MEPCO
  "b1000000-0000-4000-8000-000000000006", // GEPCO
  "b1000000-0000-4000-8000-000000000007", // HESCO
  "b1000000-0000-4000-8000-000000000008", // SEPCO
  "b1000000-0000-4000-8000-000000000009", // PESCO
  "b1000000-0000-4000-8000-000000000010", // QESCO
  "b1000000-0000-4000-8000-000000000011", // TESCO
  "b1000000-0000-4000-8000-000000000012", // HAZECO
]);

interface PeakRule {
  /** Calendar months 1–12 this rule covers. */
  months: readonly number[];
  /** Local time (Pakistan), shown as printed. */
  hours: string;
}

export interface PeakHoursSchedule {
  rules: readonly PeakRule[];
  source: string;
  note: string | null;
}

const XWDISCO: PeakHoursSchedule = {
  rules: [
    { months: [12, 1, 2], hours: "5 PM to 9 PM" },
    { months: [3, 4, 5], hours: "6 PM to 10 PM" },
    { months: [6, 7, 8], hours: "7 PM to 11 PM" },
    { months: [9, 10, 11], hours: "6 PM to 10 PM" },
  ],
  source: "S.R.O. 41–51(I)/2026, Annex-V Part-I item 10 (the distribution companies' tariff notices)",
  note: "The notices say the hours are “to be duly adjusted in case of day light time saving”.",
};

const K_ELECTRIC: PeakHoursSchedule = {
  rules: [
    { months: [4, 5, 6, 7, 8, 9, 10], hours: "6:30 PM to 10:30 PM" },
    { months: [11, 12, 1, 2, 3], hours: "6 PM to 10 PM" },
  ],
  source: "K-Electric's published tariff structure",
  note: null,
};

export function peakHoursSchedule(providerId: string): PeakHoursSchedule | null {
  if (providerId === K_ELECTRIC_PROVIDER_ID) return K_ELECTRIC;
  if (XWDISCO_PROVIDER_IDS.has(providerId)) return XWDISCO;
  return null;
}

export interface PeakHoursInfo {
  /** One line per distinct period, e.g. "Dec–Feb: 5 PM to 9 PM". */
  periods: { months: string; hours: string }[];
  source: string;
  note: string | null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The peak hours that apply in the given calendar months (e.g. the months a billing period touches), or null when
 * the provider has no sourced schedule.
 */
export function peakHoursFor(providerId: string, months: readonly number[]): PeakHoursInfo | null {
  const schedule = peakHoursSchedule(providerId);
  if (!schedule) return null;
  const rules = schedule.rules.filter((r) => r.months.some((m) => months.includes(m)));
  return {
    periods: rules.map((r) => ({ months: `${MONTHS[r.months[0] - 1]}–${MONTHS[r.months[r.months.length - 1] - 1]}`, hours: r.hours })),
    source: schedule.source,
    note: schedule.note,
  };
}
