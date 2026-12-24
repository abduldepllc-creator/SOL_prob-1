import type { MeterRegisterKind } from "@/domain/connections/types";
import type { DateKey, MonthKey } from "@/domain/shared/time";

/**
 * Tariff reference data — mirrors migrations 0015 and 0016 (tariff_sources,
 * tariff_versions, tariff_charges, tariff_peak_periods, tariff_adjustments,
 * tax_rules).
 *
 * Rates are decimal strings (Rs, up to 4 decimals) and never JS numbers.
 * Only APPROVED rows may ever produce an estimate: the database hides other
 * rows from users, and the estimate engine and service skip them as well.
 */

export const TARIFF_REVIEW_STATUSES = ["draft", "approved", "withdrawn"] as const;
export type TariffReviewStatus = (typeof TARIFF_REVIEW_STATUSES)[number];

export const TARIFF_RATE_CLASSES = ["lifeline", "protected", "unprotected", "time_of_use"] as const;
export type TariffRateClass = (typeof TARIFF_RATE_CLASSES)[number];

/** whole_slab: every unit at the rate of the slab the total falls in. telescopic: each block at its own rate. */
export type TariffSlabMethod = "whole_slab" | "telescopic";

export type TariffFixedChargeBasis = "none" | "per_connection_month" | "per_kw_sanctioned" | "per_kw_billing_demand";

export type TariffAdjustmentKind = "fuel_charges_adjustment" | "quarterly_adjustment";
export type TariffAdjustmentExemption = "lifeline" | "prepaid" | "ev_charging" | "incremental_package";

/** estimate: calculated line; not_included: listed, never shown as zero; note_only: a neutral note. */
export type TaxRuleTreatment = "estimate" | "not_included" | "note_only";

export interface TariffSource {
  id: string;
  title: string;
  url: string;
  issuer: string;
  notificationNumber: string | null;
  notificationDate: DateKey | null;
  checkedOn: DateKey;
}

export interface TariffCharge {
  id: string;
  rateClass: TariffRateClass;
  register: MeterRegisterKind;
  slabMethod: TariffSlabMethod;
  /** Units in the month, inclusive; toUnits null = no upper limit. numeric(10,2). */
  fromUnits: string;
  toUnits: string | null;
  /** Rs per kWh. */
  energyRate: string;
  /** Rs; meaning depends on fixedChargeBasis. Null exactly when the basis is "none". */
  fixedCharge: string | null;
  fixedChargeBasis: TariffFixedChargeBasis;
  /** Share of sanctioned load in the billing demand (e.g. "0.5000"); only for per_kw_billing_demand. */
  billingDemandShare: string | null;
  sourcePage: string | null;
}

interface Reviewed {
  status: TariffReviewStatus;
  approvedAt: string | null;
  approvedBy: string | null;
  notes: string | null;
}

export interface TariffVersion extends Reviewed {
  id: string;
  code: string;
  providerId: string;
  tariffCategoryId: string;
  sourceId: string;
  /** Half-open [effectiveFrom, effectiveTo). */
  effectiveFrom: DateKey;
  effectiveTo: DateKey | null;
  /** stated in the source, or derived from it (shown as a derived rule). */
  effectiveFromBasis: "stated" | "derived";
  /**
   * Set when the start date is not stated: the version started on some day in
   * [effectiveFrom, effectiveFromUncertainUntil). Periods touching that window
   * are also estimated under the version that ended on effectiveFrom.
   */
  effectiveFromUncertainUntil: DateKey | null;
  /**
   * Set when this version replaced an earlier approved version that was
   * withdrawn (e.g. a tariff notified mid-January that applies from
   * 1 January). The code is kept here because users cannot read withdrawn
   * rows. Estimates covering these dates show a short note.
   */
  replacesVersionId: string | null;
  replacesVersionCode: string | null;
  /** Rs per month where no fixed charge applies; null = unavailable. */
  minimumChargeSinglePhase: string | null;
  minimumChargeThreePhase: string | null;
  charges: TariffCharge[];
  /** Peak hours (time of use), for display only. */
  peakPeriods: TariffPeakPeriod[];
}

/** Peak hours for calendar months monthFrom..monthTo (inclusive; may wrap the year end), local time [startsAt, endsAt). */
export interface TariffPeakPeriod {
  id: string;
  sourceId: string;
  monthFrom: number;
  monthTo: number;
  /** "HH:MM" */
  startsAt: string;
  endsAt: string;
  sourcePage: string | null;
  notes: string | null;
}

export interface TariffAdjustment extends Reviewed {
  id: string;
  code: string;
  kind: TariffAdjustmentKind;
  sourceId: string;
  /** Rs per kWh; may be negative. */
  rate: string;
  /** Billing months, inclusive. */
  billingMonthFrom: MonthKey;
  billingMonthTo: MonthKey;
  exemptions: TariffAdjustmentExemption[];
  /**
   * Groups for which no official source settles whether the adjustment
   * applies. For them it is listed as "not included, unconfirmed": never
   * charged and never shown as zero.
   */
  unconfirmedExemptions: TariffAdjustmentExemption[];
  providerIds: string[];
}

export interface TaxRule extends Reviewed {
  id: string;
  /** Stable code, e.g. SALES_TAX, INCOME_TAX, ELECTRICITY_DUTY, PTV_FEE, DEBT_SERVICE_SURCHARGE, FURTHER_TAX. */
  code: string;
  name: string;
  treatment: TaxRuleTreatment;
  /** Percent of the charges shown, for treatment "estimate". */
  ratePercent: string | null;
  /** For note_only: bill amount (Rs) at or near which the note is shown; null = always. */
  noteThreshold: string | null;
  sourceId: string | null;
  effectiveFrom: DateKey;
  effectiveTo: DateKey | null;
  excludedProviders: { providerId: string; reason: string }[];
}

export interface TariffData {
  /**
   * True only for the made-up rates used in development and tests. The
   * estimate service refuses synthetic data in production, and the UI shows a
   * "SYNTHETIC — not real rates" banner whenever it is set.
   */
  synthetic: boolean;
  sources: TariffSource[];
  versions: TariffVersion[];
  adjustments: TariffAdjustment[];
  taxRules: TaxRule[];
}

/** Only approved rows. Applied by the repository's callers and again by the engine. */
export function approvedOnly(data: TariffData): TariffData {
  return {
    synthetic: data.synthetic,
    sources: data.sources,
    versions: data.versions.filter((v) => v.status === "approved"),
    adjustments: data.adjustments.filter((a) => a.status === "approved"),
    taxRules: data.taxRules.filter((t) => t.status === "approved"),
  };
}
