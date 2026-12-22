import type { MeterRegisterKind } from "@/domain/connections/types";
import type { DecimalSpec } from "@/domain/shared/decimal";

/**
 * Meter readings (user-recorded). Official readings printed on a bill are
 * stored separately with the bill and never mixed into these calculations.
 *
 * History is append-only: a reading is never edited or deleted on its own.
 * A correction is a NEW reading whose `supersedesId` points at the reading it
 * replaces; the old one stays visible in history but no longer counts.
 */

/** numeric(12,2): meter dial values and units printed on bills. */
export const READING_VALUE_SPEC: DecimalSpec = { maxIntegerDigits: 10, scale: 2 };
export const READING_SCALE = 2;
/** Units = reading difference (scale 2) × multiplier (scale 4) → scale 6, exact. */
export const UNITS_SCALE = 6;

export const READING_KINDS = ["regular", "opening", "closing"] as const;
/** regular: a normal reading. opening: first reading of a new meter. closing: final reading of a removed meter. */
export type ReadingKind = (typeof READING_KINDS)[number];

export const READING_SOURCES = ["manual_entry", "meter_replacement", "correction"] as const;
export type ReadingSource = (typeof READING_SOURCES)[number];

export const READING_STATUSES = ["confirmed", "unconfirmed"] as const;
/** Only confirmed, non-superseded readings are used in calculations. */
export type ReadingStatus = (typeof READING_STATUSES)[number];

/** Allowed number of digits on a meter dial, for rollover (wrap-around to zero). */
export const DIAL_DIGITS_MIN = 4;
export const DIAL_DIGITS_MAX = 9;

export interface ReadingValue {
  register: MeterRegisterKind;
  /** Normalized decimal string with 2 places, e.g. "12345.00". */
  value: string;
  /** True when the dial passed its maximum and restarted from zero since the previous reading. */
  rolledOver: boolean;
  /** Digits on the dial (before the decimal point); set only when rolledOver. */
  dialDigits: number | null;
}

/** Persistence shape — mirrors public.meter_readings + public.reading_register_values. */
export interface MeterReadingRecord {
  id: string;
  userId: string;
  connectionId: string;
  meterId: string;
  /** ISO instant. */
  readAt: string;
  kind: ReadingKind;
  source: ReadingSource;
  status: ReadingStatus;
  /** The reading this one corrects (replaces), if any. */
  supersedesId: string | null;
  correctionReason: string | null;
  notes: string | null;
  values: ReadingValue[];
  createdAt: string;
}

export type NewMeterReadingRecord = Omit<MeterReadingRecord, "userId" | "createdAt">;

/** The subset of a meter the calculations need. */
export interface MeterForUsage {
  id: string;
  multiplier: string;
  meteringMode: "standard" | "time_of_use";
  installedAt: string | null;
  removedAt: string | null;
}

/** The subset of a reading the calculations need. */
export type ReadingForUsage = Pick<
  MeterReadingRecord,
  "id" | "meterId" | "readAt" | "kind" | "status" | "supersedesId" | "values"
>;

// ---------------------------------------------------------------------------
// Meter setting corrections (audit trail) and replacement
// ---------------------------------------------------------------------------

export const METER_SETTINGS = ["metering_mode", "multiplier"] as const;
export type MeterSetting = (typeof METER_SETTINGS)[number];

/** Persistence shape — mirrors public.meter_setting_corrections. Append-only. */
export interface MeterSettingCorrectionRecord {
  id: string;
  userId: string;
  connectionId: string;
  meterId: string;
  setting: MeterSetting;
  oldValue: string;
  newValue: string;
  reason: string;
  createdAt: string;
}

export type NewMeterSettingCorrection = Pick<MeterSettingCorrectionRecord, "connectionId" | "meterId" | "setting" | "newValue" | "reason">;

export interface MeterReplacementInput {
  connectionId: string;
  oldMeterId: string;
  closingReadingId: string;
  closingReadAt: string;
  closingValues: ReadingValue[];
  /** ISO date the old meter was removed and the new one installed (Karachi). */
  replacedOn: string;
  newMeterId: string;
  newMeter: { serialNumber: string | null; meteringMode: "standard" | "time_of_use"; multiplier: string };
  openingReadingId: string;
  openingReadAt: string;
  openingValues: ReadingValue[];
  notes: string | null;
}
