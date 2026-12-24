import { PROVIDERS } from "@/data/reference/providers";
import type {
  TariffAdjustment,
  TariffCharge,
  TariffData,
  TariffSource,
  TariffVersion,
  TaxRule,
} from "@/domain/tariffs/types";

/**
 * APPROVED REAL TARIFF ROWS — residential (A-1), CY2026.
 *
 * Exactly the rows delivered by migration 20261226000200_approved_tariffs_2026.sql
 * (a unit test checks that the migration matches this file). Used by the mock
 * adapter (unless MOCK_TARIFF_DATA=synthetic) and by the worked-example tests.
 *
 * Approval: "approved by owner via prompt, verified by agent", 2026-12-24.
 * The owner approved the V1 and V2 residential rows, FFCA 2.86 and QTA 1.1948
 * and 0.5194, then sales tax (18%) and the income tax note. Each row was loaded
 * ONLY where the agent read an official document and the value matched
 * exactly (docs/tariff-review-2026.md §0e lists what was read, page by page).
 *
 * Deliberately NOT loaded (unreadable in every official copy, or not approved):
 *   - V1 time-of-use peak and off-peak rates for the 11 XWDISCOs (Annex-A-1 is
 *     blurred in all 13 copies); V1 time of use for K-Electric IS loaded.
 *   - Minimum monthly charges (Rs 75 / Rs 150): the footnote is blurred in every
 *     copy. Left null: the estimate lists the minimum charge as "not included".
 *   - V3 (Annex-B-1), DSS, electricity duty, PTV fee, further tax.
 *
 * Never edit a row here without a new migration: approved rows are frozen.
 */

export const APPROVAL = {
  approvedAt: "2026-12-24T00:00:00.000Z",
  approvedBy: "approved by owner via prompt, verified by agent",
} as const;

const RESIDENTIAL = "c1000000-0000-4000-8000-000000000001";
const K_ELECTRIC = "b1000000-0000-4000-8000-000000000002";
const TESCO = "b1000000-0000-4000-8000-000000000011";
const XWDISCOS = PROVIDERS.map((p) => p.id).filter((id) => id !== K_ELECTRIC);
const ALL_PROVIDERS = PROVIDERS.map((p) => p.id);

// --- Sources -------------------------------------------------------------------------
const SRC = {
  D0112: "7a000000-0000-4000-8000-000000000001",
  S52: "7a000000-0000-4000-8000-000000000002",
  D1102: "7a000000-0000-4000-8000-000000000003",
  S279: "7a000000-0000-4000-8000-000000000004",
  DFCA10: "7a000000-0000-4000-8000-000000000005",
  S2353: "7a000000-0000-4000-8000-000000000006",
  S2356: "7a000000-0000-4000-8000-000000000007",
  S1501: "7a000000-0000-4000-8000-000000000008",
  STA: "7a000000-0000-4000-8000-000000000009",
  ITO: "7a000000-0000-4000-8000-000000000010",
} as const;

const CHECKED_ON = "2026-12-24";

const SOURCES: TariffSource[] = [
  {
    id: SRC.D0112,
    title: "NEPRA decision on the Federal Government motion: uniform consumer-end tariff CY2026 (Annex-A-1, Annex-C)",
    url: "https://nepra.org.pk/tariff/Tariff/Ex-WAPDA%20DISCOS/2026/Decision%20of%20the%20Authority%20Motion%20of%20Federal%20Govt.%201004-23%20dated%2012.01.2026.PDF",
    issuer: "NEPRA",
    notificationNumber: "NEPRA/R/ADG(Trf)/TRF-100/1004-23",
    notificationDate: "2026-01-12",
    checkedOn: CHECKED_ON,
  },
  {
    id: SRC.S52,
    title: "GoP Applicable Schedule of Tariff for K-Electric Consumers, CY2026 (Annex-C)",
    url: "https://nepra.org.pk/tariff/Tariff/Notifications/2026/01%20Jan/S.R.O.%2052%281%292026%20dated%2013.01.2026.pdf",
    issuer: "Government of Pakistan (NEPRA notification)",
    notificationNumber: "S.R.O. 52(I)/2026",
    notificationDate: "2026-01-13",
    checkedOn: CHECKED_ON,
  },
  {
    id: SRC.D1102,
    title: "NEPRA decision on the Federal Government motion and policy guidelines for rationalization of tariff (XWDISCOs and K-Electric)",
    url: "https://nepra.org.pk/tariff/Tariff/Ex-WAPDA%20DISCOS/2026/TRF-100%20XWDISCOS%20AND%20KE%20RATIONALIZATION%20OF%20TARIFF%2011-02-2026%202935-57.pdf",
    issuer: "NEPRA",
    notificationNumber: "NEPRA/R/DG(Trf)/TRF-100/2935-57",
    notificationDate: "2026-02-11",
    checkedOn: CHECKED_ON,
  },
  {
    id: SRC.S279,
    title: "Rationalization of tariff of XWDISCOs and K-Electric (modifies S.R.O. 41-52(I)/2026)",
    url: "https://nepra.org.pk/tariff/Tariff/Notifications/2026/02%20Feb/S.R.O.%20279%281%292026%20dated%2012-02-2026.pdf",
    issuer: "Government of Pakistan (NEPRA notification)",
    notificationNumber: "S.R.O. 279(I)/2026",
    notificationDate: "2026-02-12",
    checkedOn: CHECKED_ON,
  },
  {
    id: SRC.DFCA10,
    title: "NEPRA decision: fuel charges adjustment for XWDISCOs, October 2026 (FFCA applied in the December 2026 billing month)",
    url: "https://nepra.org.pk/tariff/Tariff/Ex-WAPDA%20DISCOS/2026/TRF-100%20XWDISCOS%20FCA%20OCT-2026%2008-12-2026%2023131-49.PDF",
    issuer: "NEPRA",
    notificationNumber: "NEPRA TRF-100 23131-49",
    notificationDate: "2026-12-08",
    checkedOn: CHECKED_ON,
  },
  {
    id: SRC.S2353,
    title: "Forward-looking fuel charges adjustment (FFCA) for October to December 2026",
    url: "https://nepra.org.pk/tariff/Tariff/Notifications/2026/12%20Dec/SRO2353%28I%292026%20FFCA%20XWDISCOs%20Oct-2026%20to%20Dec-2026%20Dated%2008-12-2026.PDF",
    issuer: "NEPRA",
    notificationNumber: "S.R.O. 2353(I)/2026",
    notificationDate: "2026-12-08",
    checkedOn: CHECKED_ON,
  },
  {
    id: SRC.S2356,
    title: "Periodic (quarterly) adjustment in tariff, 3rd quarter of CY2026",
    url: "https://nepra.org.pk/tariff/Tariff/Notifications/2026/12%20Dec/SRO%202356%28I%29-2026%20Dated%2009-12-2026.pdf",
    issuer: "NEPRA",
    notificationNumber: "S.R.O. 2356(I)/2026",
    notificationDate: "2026-12-09",
    checkedOn: CHECKED_ON,
  },
  {
    id: SRC.S1501,
    title: "Periodic (quarterly) adjustment in tariff, 2nd quarter of CY2026",
    url: "https://nepra.org.pk/tariff/Tariff/Notifications/2026/09%20Sep/SRO%201501%28I%29-2026%20Dated%2007-09-2026.pdf",
    issuer: "NEPRA",
    notificationNumber: "S.R.O. 1501(I)/2026",
    notificationDate: "2026-09-07",
    checkedOn: CHECKED_ON,
  },
  {
    id: SRC.STA,
    title: "Sales Tax Act, 1990, s.3(1) (FBR consolidated text, amended up to 30-06-2026)",
    url: "https://download1.fbr.gov.pk/Docs/20267171373418951SalesTaxAct1990updatedupto30.06.2026.pdf",
    issuer: "Federal Board of Revenue",
    notificationNumber: null,
    notificationDate: null,
    checkedOn: CHECKED_ON,
  },
  {
    id: SRC.ITO,
    title: "Income Tax Ordinance, 2001, s.235 and First Schedule Part IV (FBR consolidated text, amended up to 30-06-2026)",
    url: "https://download1.fbr.gov.pk/Docs/2026724177725705IncomeTaxOrdinanace2001.pdf",
    issuer: "Federal Board of Revenue",
    notificationNumber: null,
    notificationDate: null,
    checkedOn: CHECKED_ON,
  },
];

// --- Charges ---------------------------------------------------------------------------
type Fixed = Pick<TariffCharge, "fixedCharge" | "fixedChargeBasis" | "billingDemandShare">;
const NONE: Fixed = { fixedCharge: null, fixedChargeBasis: "none", billingDemandShare: null };
const perConnection = (rs: string): Fixed => ({ fixedCharge: rs, fixedChargeBasis: "per_connection_month", billingDemandShare: null });
const perKw = (rs: string): Fixed => ({ fixedCharge: rs, fixedChargeBasis: "per_kw_sanctioned", billingDemandShare: null });
const perKwDemand = (rs: string, share: string): Fixed => ({ fixedCharge: rs, fixedChargeBasis: "per_kw_billing_demand", billingDemandShare: share });

/** One slab row (without id); ids are derived from the version id and the row's position. */
type Row = Omit<TariffCharge, "id">;
const row = (
  rateClass: TariffCharge["rateClass"],
  register: TariffCharge["register"],
  slabMethod: TariffCharge["slabMethod"],
  fromUnits: string,
  toUnits: string | null,
  energyRate: string,
  fixed: Fixed,
  sourcePage: string,
): Row => ({ rateClass, register, slabMethod, fromUnits, toUnits, energyRate, ...fixed, sourcePage });

// Lifeline: no slab benefit ("will not be given any slab benefit"): the whole total at one slab's rate.
// Protected: one-previous-slab benefit (telescopic). Unprotected: whole slab (derived rule, accepted provisionally).
function v1Rows(page: string, timeOfUse: boolean): Row[] {
  const rows: Row[] = [
    row("lifeline", "total", "whole_slab", "0", "50", "3.95", NONE, page),
    row("lifeline", "total", "whole_slab", "51", "100", "7.74", NONE, page),
    row("protected", "total", "telescopic", "0", "100", "10.54", NONE, page),
    row("protected", "total", "telescopic", "101", "200", "13.01", NONE, page),
    row("unprotected", "total", "whole_slab", "0", "100", "22.44", NONE, page),
    row("unprotected", "total", "whole_slab", "101", "200", "28.91", NONE, page),
    row("unprotected", "total", "whole_slab", "201", "300", "33.10", NONE, page),
    row("unprotected", "total", "whole_slab", "301", "400", "37.99", perConnection("200"), page),
    row("unprotected", "total", "whole_slab", "401", "500", "40.20", perConnection("400"), page),
    row("unprotected", "total", "whole_slab", "501", "600", "41.62", perConnection("600"), page),
    row("unprotected", "total", "whole_slab", "601", "700", "42.76", perConnection("800"), page),
    row("unprotected", "total", "whole_slab", "701", null, "47.69", perConnection("1000"), page),
  ];
  if (timeOfUse) {
    // K-Electric Annex-C (V1): peak 46.85 with Rs 1,000 per consumer per month; off-peak 40.53.
    rows.push(row("time_of_use", "peak", "whole_slab", "0", null, "46.85", perConnection("1000"), page));
    rows.push(row("time_of_use", "off_peak", "whole_slab", "0", null, "40.53", NONE, page));
  }
  return rows;
}

function v2Rows(page: string): Row[] {
  return [
    row("lifeline", "total", "whole_slab", "0", "50", "3.95", NONE, page),
    row("lifeline", "total", "whole_slab", "51", "100", "7.74", NONE, page),
    row("protected", "total", "telescopic", "0", "100", "10.54", perKw("200"), page),
    row("protected", "total", "telescopic", "101", "200", "13.01", perKw("300"), page),
    row("unprotected", "total", "whole_slab", "0", "100", "22.44", perKw("275"), page),
    row("unprotected", "total", "whole_slab", "101", "200", "28.91", perKw("300"), page),
    row("unprotected", "total", "whole_slab", "201", "300", "33.10", perKw("350"), page),
    row("unprotected", "total", "whole_slab", "301", "400", "36.46", perKw("400"), page),
    row("unprotected", "total", "whole_slab", "401", "500", "38.95", perKw("500"), page),
    row("unprotected", "total", "whole_slab", "501", "600", "40.22", perKw("675"), page),
    row("unprotected", "total", "whole_slab", "601", "700", "41.85", perKw("675"), page),
    row("unprotected", "total", "whole_slab", "701", null, "47.20", perKw("675"), page),
    // "based on 50% of the sanctioned load or MDI, whichever is higher" (D1102 para 10, Note 2).
    row("time_of_use", "peak", "whole_slab", "0", null, "46.85", NONE, page),
    row("time_of_use", "off_peak", "whole_slab", "0", null, "34.53", perKwDemand("675", "0.5000"), page),
  ];
}

// --- Versions -----------------------------------------------------------------------------
const providerSeq = (providerId: string) => Number(providerId.slice(-2));
const versionId = (providerId: string, n: 1 | 2) => `7b000000-0000-4000-8000-0000000${String(providerSeq(providerId)).padStart(2, "0")}${n}00`;
const withIds = (vid: string, rows: Row[]): TariffCharge[] =>
  rows.map((r, i) => ({ id: `7c${vid.slice(2, -2)}${String(i + 1).padStart(2, "0")}`, ...r }));

const approved = { status: "approved" as const, ...APPROVAL };

function versionsFor(providerId: string): TariffVersion[] {
  const ke = providerId === K_ELECTRIC;
  const v1 = versionId(providerId, 1);
  const v2 = versionId(providerId, 2);
  const common = { providerId, tariffCategoryId: RESIDENTIAL, minimumChargeSinglePhase: null, minimumChargeThreePhase: null, replacesVersionId: null, replacesVersionCode: null, peakPeriods: [] };
  return [
    {
      ...common,
      ...approved,
      id: v1,
      code: "CY2026-V1",
      sourceId: ke ? SRC.S52 : SRC.D0112,
      effectiveFrom: "2026-01-01",
      effectiveTo: "2026-02-01",
      effectiveFromBasis: "stated",
      effectiveFromUncertainUntil: null,
      notes: ke
        ? "V1 K-Electric: read from S.R.O. 52(I)/2026 Annex-C p21 and NEPRA decision 12-01-2026 Annex-C p19 (both clear, identical). In force from 01-01-2026 (D0112 para 27). Minimum charges not loaded (not printed in Annex-C)."
        : "V1 XWDISCOs: read from NEPRA decision 11-02-2026 p8, 'Before' column (clear); consistent with D0112 Annex-A-1 p14 (blurred). Time-of-use peak/off-peak NOT loaded: unreadable in all 13 copies of Annex-A-1. Minimum charges not loaded (footnote blurred). In force from 01-01-2026 (D0112 para 27).",
      charges: withIds(v1, v1Rows(ke ? "S52 p21; D0112 p19" : "D1102 p8 (Before); D0112 p14", ke)),
    },
    {
      ...common,
      ...approved,
      id: v2,
      code: "CY2026-V2",
      sourceId: ke ? SRC.S279 : SRC.D1102,
      effectiveFrom: "2026-02-01",
      // XWDISCOs: Annex-B-1 (V3, still draft) applies from about 13-01-2027. K-Electric: open (no official end date).
      effectiveTo: ke ? null : "2027-01-13",
      effectiveFromBasis: "derived",
      effectiveFromUncertainUntil: "2026-03-01",
      notes: ke
        ? "V2 K-Electric: read from S.R.O. 279(I)/2026 Annex-C p20 and NEPRA decision 11-02-2026 Annex-C p19 (both clear, identical). Start not stated ('notify immediately'): stored from 01-02-2026, uncertain until 01-03-2026. No end date."
        : "V2 XWDISCOs: read from NEPRA decision 11-02-2026 para 10 p5 (GoP applicable uniform rates; approved in para 21), matching both Annex-C copies. Start not stated: stored from 01-02-2026, uncertain until 01-03-2026. Ends 13-01-2027 (derived: Annex-B-1, still draft).",
      charges: withIds(v2, v2Rows(ke ? "S279 p20; D1102 p19" : "D1102 p5 para 10")),
    },
  ];
}

// --- Adjustments -------------------------------------------------------------------------
const ADJUSTMENTS: TariffAdjustment[] = [
  {
    ...approved,
    id: "7d000000-0000-4000-8000-000000000001",
    code: "QTA-Q2-CY2026",
    kind: "quarterly_adjustment",
    sourceId: SRC.S1501,
    rate: "0.5194",
    billingMonthFrom: "2026-09",
    billingMonthTo: "2026-11",
    exemptions: ["lifeline", "prepaid", "incremental_package"],
    unconfirmedExemptions: [],
    providerIds: ALL_PROVIDERS,
    notes: "S.R.O. 1501(I)/2026 paras 2-3: Rs.0.5194/kWh, September to November 2026, all categories except lifeline, incremental consumption package units and prepaid; K-Electric too.",
  },
  {
    ...approved,
    id: "7d000000-0000-4000-8000-000000000002",
    code: "QTA-Q3-CY2026",
    kind: "quarterly_adjustment",
    sourceId: SRC.S2356,
    rate: "1.1948",
    billingMonthFrom: "2026-12",
    billingMonthTo: "2027-02",
    exemptions: ["lifeline", "prepaid", "incremental_package"],
    unconfirmedExemptions: [],
    providerIds: ALL_PROVIDERS,
    notes: "S.R.O. 2356(I)/2026 paras 2-3: Rs.1.1948/kWh, December 2026 to February 2027, all categories except lifeline, incremental consumption package units and prepaid; K-Electric too.",
  },
  {
    ...approved,
    id: "7d000000-0000-4000-8000-000000000003",
    code: "FFCA-2026-12",
    kind: "fuel_charges_adjustment",
    sourceId: SRC.DFCA10,
    rate: "2.8600",
    billingMonthFrom: "2026-12",
    billingMonthTo: "2026-12",
    exemptions: ["lifeline", "prepaid", "ev_charging"],
    unconfirmedExemptions: [],
    providerIds: ALL_PROVIDERS,
    notes: "FFCA Rs.2.86/kWh (S.R.O. 2353(I)/2026 para 33(i)). For the December 2026 billing month, NEPRA decision 08-12-2026 (FCA October 2026) para 31(c): 'applicable to all the consumer categories of KE and XWDISCOs, except lifeline consumers, Electric Vehicle Charging Stations (EVCS) and pre-paid electricity consumers'.",
  },
  {
    ...approved,
    id: "7d000000-0000-4000-8000-000000000004",
    code: "FFCA-2027-01-02",
    kind: "fuel_charges_adjustment",
    sourceId: SRC.S2353,
    rate: "2.8600",
    billingMonthFrom: "2027-01",
    billingMonthTo: "2027-02",
    exemptions: [],
    unconfirmedExemptions: ["lifeline", "prepaid", "ev_charging"],
    providerIds: ALL_PROVIDERS,
    notes: "FFCA Rs.2.86/kWh, charged in January and February 2027 (S.R.O. 2353(I)/2026 para 33(i), (v)). S.R.O. 2353 names no exempt category; the FCA decisions that set how it applies in January and February are not issued yet, so lifeline, prepaid and EV charging are unconfirmed.",
  },
];

// --- Taxes ---------------------------------------------------------------------------------
const TAX_RULES: TaxRule[] = [
  {
    ...approved,
    id: "7e000000-0000-4000-8000-000000000001",
    code: "SALES_TAX",
    name: "Sales tax (18%)",
    treatment: "estimate",
    ratePercent: "18.0000",
    noteThreshold: null,
    sourceId: SRC.STA,
    // "[eighteen] per cent" substituted for seventeen by the Finance (Supplementary) Act, 2023 (footnote 142).
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    excludedProviders: [{ providerId: TESCO, reason: "TESCO's sales tax position (tribal areas exemption) is not confirmed." }],
    notes: "Sales Tax Act 1990 s.3(1): 'at the rate of [eighteen] per cent'. Shown as a separate line on the charges shown; the legal base also includes duties and fees that are not confirmed.",
  },
  {
    ...approved,
    id: "7e000000-0000-4000-8000-000000000002",
    code: "INCOME_TAX",
    name: "Income tax (s.235)",
    treatment: "note_only",
    ratePercent: null,
    noteThreshold: "25000.00",
    sourceId: SRC.ITO,
    effectiveFrom: "2026-07-01",
    effectiveTo: null,
    excludedProviders: [],
    notes:
      "Income tax (s.235) may apply: 7.5% of the bill when the monthly bill is Rs 25,000 or more, unless you are on the Active Taxpayers' List. It is not included in the estimate.",
  },
];

export const APPROVED_TARIFF_DATA: TariffData | null = {
  synthetic: false,
  sources: SOURCES,
  versions: PROVIDERS.map((p) => p.id).flatMap(versionsFor),
  adjustments: ADJUSTMENTS,
  taxRules: TAX_RULES,
};

/** For the migration test: the providers each group applies to. */
export const APPROVED_TARIFF_GROUPS = { XWDISCOS, K_ELECTRIC, ALL_PROVIDERS } as const;
