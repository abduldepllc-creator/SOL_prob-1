import { PROVIDERS } from "@/data/reference/providers";
import type { TariffCharge, TariffData, TariffPeakPeriod, TariffVersion } from "@/domain/tariffs/types";

/**
 * SYNTHETIC TARIFF DATA — NOT REAL RATES.
 *
 * Used only by the mock adapter (local development and tests) so the estimate
 * engine can be exercised end to end. Every rate is a deliberately round,
 * obviously fake number, and the source says so. Real rates are loaded only
 * after the owner approves them (docs/tariff-review-2026.md), through a new
 * migration — never from this file.
 *
 * Dates mirror the real situation (docs/tariff-review-2026.md §2), not its rates:
 *   SYNTHETIC-A  [2026-01-01, 2026-02-01)  start stated
 *   SYNTHETIC-B  [2026-02-01, 2027-01-13)  start derived, uncertain until 2026-03-01
 *                (like V2, S.R.O. 279: "notify immediately"); for the XWDISCOs it
 *                ends where the Annex-B-1 tariff would begin, with NO approved
 *                successor, so periods past 2027-01-13 show the "not covered" days.
 *                K-ELECTRIC: open-ended. Annex-B-1 is an XWDISCO schedule (D0112
 *                para 26 gives K-Electric Annex-C), and no official source ends
 *                K-Electric's V2 on 13-01-2027 (docs/tariff-review-2026.md §0d).
 *
 * Also contains DRAFT rows with absurd rates (99.00) that must never appear
 * in any estimate: tests use them to prove unapproved data is ignored.
 */
export const SYNTHETIC_SOURCE_ID = "5e000000-0000-4000-8000-000000000001";
const RESIDENTIAL = "c1000000-0000-4000-8000-000000000001";
const TESCO = "b1000000-0000-4000-8000-000000000011";
export const K_ELECTRIC_PROVIDER_ID = "b1000000-0000-4000-8000-000000000002";
/** End of SYNTHETIC-B (V2) for the XWDISCOs: where Annex-B-1 would begin. K-Electric has none. */
export const XWDISCO_V2_END = "2027-01-13";

let seq = 0;
const id = (prefix: string) => `${prefix}-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

const charge = (
  rateClass: TariffCharge["rateClass"],
  register: TariffCharge["register"],
  slabMethod: TariffCharge["slabMethod"],
  fromUnits: string,
  toUnits: string | null,
  energyRate: string,
  fixed: Pick<TariffCharge, "fixedCharge" | "fixedChargeBasis" | "billingDemandShare"> = { fixedCharge: null, fixedChargeBasis: "none", billingDemandShare: null },
): TariffCharge => ({ id: id("5c000000"), rateClass, register, slabMethod, fromUnits, toUnits, energyRate, ...fixed, sourcePage: "synthetic" });

const perConnection = (amount: string) => ({ fixedCharge: amount, fixedChargeBasis: "per_connection_month" as const, billingDemandShare: null });
const perKw = (amount: string) => ({ fixedCharge: amount, fixedChargeBasis: "per_kw_sanctioned" as const, billingDemandShare: null });
const demand = (amount: string, share: string) => ({ fixedCharge: amount, fixedChargeBasis: "per_kw_billing_demand" as const, billingDemandShare: share });

/** Synthetic peak hours: deliberately odd times so they cannot be mistaken for real ones. */
const peakPeriods = (): TariffPeakPeriod[] => [
  { id: id("5f000000"), sourceId: SYNTHETIC_SOURCE_ID, monthFrom: 11, monthTo: 4, startsAt: "17:07", endsAt: "21:07", sourcePage: "synthetic", notes: "SYNTHETIC" },
  { id: id("5f000000"), sourceId: SYNTHETIC_SOURCE_ID, monthFrom: 5, monthTo: 10, startsAt: "18:07", endsAt: "22:07", sourcePage: "synthetic", notes: "SYNTHETIC" },
];

const approved = { status: "approved" as const, approvedAt: "2026-12-24T00:00:00.000Z", approvedBy: "synthetic fixture", notes: "SYNTHETIC — not a real tariff." };
const draft = { status: "draft" as const, approvedAt: null, approvedBy: null, notes: "SYNTHETIC DRAFT — must never be used." };

function versionsFor(providerId: string): TariffVersion[] {
  const base = {
    providerId,
    tariffCategoryId: RESIDENTIAL,
    sourceId: SYNTHETIC_SOURCE_ID,
    minimumChargeSinglePhase: "10.00",
    minimumChargeThreePhase: "20.00",
    replacesVersionId: null,
    replacesVersionCode: null,
  };
  const lifeline = [charge("lifeline", "total", "whole_slab", "0", "50", "1.00"), charge("lifeline", "total", "whole_slab", "51", "100", "2.00")];
  return [
    {
      ...base,
      ...approved,
      id: id("5a000000"),
      code: "SYNTHETIC-A",
      effectiveFrom: "2026-01-01",
      effectiveTo: "2026-02-01",
      effectiveFromBasis: "stated",
      effectiveFromUncertainUntil: null,
      peakPeriods: peakPeriods(),
      charges: [
        ...lifeline,
        charge("protected", "total", "telescopic", "0", "100", "3.00"),
        charge("protected", "total", "telescopic", "101", "200", "4.00"),
        charge("unprotected", "total", "whole_slab", "0", "100", "5.00"),
        charge("unprotected", "total", "whole_slab", "101", "200", "6.00"),
        charge("unprotected", "total", "whole_slab", "201", "300", "7.00"),
        charge("unprotected", "total", "whole_slab", "301", "400", "8.00", perConnection("100.00")),
        charge("unprotected", "total", "whole_slab", "401", null, "9.00", perConnection("200.00")),
        charge("time_of_use", "peak", "whole_slab", "0", null, "12.00"),
        charge("time_of_use", "off_peak", "whole_slab", "0", null, "10.00", demand("100.00", "0.2500")),
      ],
    },
    {
      ...base,
      ...approved,
      id: id("5a000000"),
      code: "SYNTHETIC-B",
      effectiveFrom: "2026-02-01",
      effectiveTo: providerId === K_ELECTRIC_PROVIDER_ID ? null : XWDISCO_V2_END,
      effectiveFromBasis: "derived",
      effectiveFromUncertainUntil: "2026-03-01",
      peakPeriods: peakPeriods(),
      charges: [
        ...lifeline.map((c) => ({ ...c, id: id("5c000000") })),
        charge("protected", "total", "telescopic", "0", "100", "3.00", perKw("50.00")),
        charge("protected", "total", "telescopic", "101", "200", "4.00", perKw("60.00")),
        charge("unprotected", "total", "whole_slab", "0", "100", "5.00", perKw("70.00")),
        charge("unprotected", "total", "whole_slab", "101", "200", "6.00", perKw("80.00")),
        charge("unprotected", "total", "whole_slab", "201", "300", "7.00", perKw("90.00")),
        charge("unprotected", "total", "whole_slab", "301", "400", "8.00", perKw("100.00")),
        charge("unprotected", "total", "whole_slab", "401", null, "9.00", perKw("110.00")),
        charge("time_of_use", "peak", "whole_slab", "0", null, "12.00"),
        charge("time_of_use", "off_peak", "whole_slab", "0", null, "10.00", demand("100.00", "0.5000")),
      ],
    },
    {
      ...base,
      ...draft,
      id: id("5a000000"),
      code: "SYNTHETIC-DRAFT",
      effectiveFrom: "2026-01-01",
      effectiveTo: null,
      effectiveFromBasis: "stated",
      effectiveFromUncertainUntil: null,
      peakPeriods: [],
      charges: ["lifeline", "protected", "unprotected"]
        .map((rc) => charge(rc as TariffCharge["rateClass"], "total", "whole_slab", "0", null, "99.00", perConnection("9999.00")))
        .concat([charge("time_of_use", "peak", "whole_slab", "0", null, "99.00"), charge("time_of_use", "off_peak", "whole_slab", "0", null, "99.00")]),
    },
  ];
}

export function syntheticTariffData(): TariffData {
  const providerIds = PROVIDERS.map((p) => p.id);
  return {
    synthetic: true,
    sources: [
      {
        id: SYNTHETIC_SOURCE_ID,
        title: "SYNTHETIC TEST DATA — not a real tariff",
        url: "https://example.invalid/synthetic-tariff",
        issuer: "BijliWise test fixture",
        notificationNumber: null,
        notificationDate: null,
        checkedOn: "2026-12-24",
      },
    ],
    versions: providerIds.flatMap(versionsFor),
    adjustments: [
      {
        ...approved,
        id: id("5d000000"),
        code: "SYNTHETIC-QTA",
        kind: "quarterly_adjustment",
        sourceId: SYNTHETIC_SOURCE_ID,
        rate: "0.5000",
        billingMonthFrom: "2026-11",
        billingMonthTo: "2027-01",
        exemptions: ["lifeline", "prepaid"],
        unconfirmedExemptions: [],
        providerIds,
      },
      {
        ...draft,
        id: id("5d000000"),
        code: "SYNTHETIC-FCA-DRAFT",
        kind: "fuel_charges_adjustment",
        sourceId: SYNTHETIC_SOURCE_ID,
        rate: "99.0000",
        billingMonthFrom: "2026-01",
        billingMonthTo: "2027-12",
        exemptions: [],
        unconfirmedExemptions: [],
        providerIds,
      },
    ],
    taxRules: [
      {
        ...approved,
        id: id("5b000000"),
        code: "SALES_TAX",
        name: "Sales tax (synthetic 10%)",
        treatment: "estimate",
        ratePercent: "10.0000",
        noteThreshold: null,
        sourceId: SYNTHETIC_SOURCE_ID,
        effectiveFrom: "2026-01-01",
        effectiveTo: null,
        excludedProviders: [{ providerId: TESCO, reason: "TESCO's sales tax position is not confirmed." }],
      },
      {
        ...approved,
        id: id("5b000000"),
        code: "INCOME_TAX",
        name: "Income tax (synthetic note)",
        treatment: "note_only",
        ratePercent: null,
        noteThreshold: "1000.00",
        sourceId: SYNTHETIC_SOURCE_ID,
        effectiveFrom: "2026-01-01",
        effectiveTo: null,
        excludedProviders: [],
        notes: "SYNTHETIC NOTE: income tax may apply to bills of this size. It is not included in the estimate.",
      },
      {
        ...draft,
        id: id("5b000000"),
        code: "PTV_FEE",
        name: "PTV fee (synthetic draft)",
        treatment: "estimate",
        ratePercent: "99.0000",
        noteThreshold: null,
        sourceId: SYNTHETIC_SOURCE_ID,
        effectiveFrom: "2026-01-01",
        effectiveTo: null,
        excludedProviders: [],
      },
    ],
  };
}
