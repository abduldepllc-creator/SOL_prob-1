/**
 * Electricity connection and meter domain model.
 *
 * A *connection* is the supply point on the bill (provider, tariff category,
 * reference number, phase, sanctioned load). A *meter* is the physical device
 * that records consumption for that connection. A connection has many meters
 * over time (replacements) but at most one active meter (removedAt === null).
 *
 * Responsibilities are deliberately not duplicated:
 *   - connection.meterType     electrical supply (single- or three-phase)
 *   - connection.sanctionedLoadKw  contracted load
 *   - tariffCategoryId         billing class only (residential, commercial…);
 *                              it never says whether a meter is time-of-use
 *   - meter.meteringMode       the ONLY source of truth for time-of-use
 *   - meter.multiplier         the device's multiplying factor
 * Each metering mode maps to the set of meter *registers* a reading needs
 * (readings will store one value per register per meter).
 */

export const METER_TYPES = ["single_phase", "three_phase"] as const;
export type MeterType = (typeof METER_TYPES)[number];

/**
 * "net_metering" is intentionally NOT listed yet; it will be added together
 * with a new migration (ALTER TYPE ... ADD VALUE) when solar support lands.
 */
export const METERING_MODES = ["standard", "time_of_use"] as const;
export type MeteringMode = (typeof METERING_MODES)[number];

export const CONNECTION_STATUSES = ["active", "inactive"] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

/** Registers a meter can expose. "import"/"export" are reserved for net-metering. */
export const METER_REGISTER_KINDS = ["total", "peak", "off_peak", "import", "export"] as const;
export type MeterRegisterKind = (typeof METER_REGISTER_KINDS)[number];

const REGISTERS_BY_MODE: Record<MeteringMode, readonly MeterRegisterKind[]> = {
  standard: ["total"],
  time_of_use: ["peak", "off_peak"],
};

/** The registers a meter reading must capture for a given metering mode. */
export function registersForMeteringMode(mode: MeteringMode): readonly MeterRegisterKind[] {
  return REGISTERS_BY_MODE[mode];
}

/**
 * The consumer reference number never leaves the server in plain text.
 * Storage keeps four derived values (mirrors the database columns):
 *  - ciphertext: "v1.<kid>.<iv>.<tag>.<ct>", AES-256-GCM bound (AAD) to the
 *    owning user and connection, decryptable only with the server keyring
 *  - fingerprint: keyed HMAC-SHA256 used for duplicate detection
 *  - fingerprintKeyVersion: id of the HMAC key that produced the fingerprint
 *  - last4: for masked display
 */
export interface ProtectedReferenceNumber {
  ciphertext: string;
  fingerprint: string;
  fingerprintKeyVersion: string;
  last4: string;
}

/**
 * Residential status as printed on the bill (S.R.O. 46(I)/2026 Annex-V A-1
 * defines it; the app never decides it). Confirmed by the user per connection.
 */
export const RESIDENTIAL_STATUSES = ["lifeline", "protected", "unprotected"] as const;
export type ResidentialStatus = (typeof RESIDENTIAL_STATUSES)[number];

/** Persistence shape — mirrors public.electricity_connections. */
export interface ConnectionRecord {
  id: string;
  userId: string;
  providerId: string;
  tariffCategoryId: string;
  nickname: string;
  referenceNumber: ProtectedReferenceNumber;
  meterType: MeterType;
  /** numeric(8,2) as a normalized string, or null when unknown. */
  sanctionedLoadKw: string | null;
  /** Confirmed by the user from their bill; null = not confirmed (no estimate). */
  residentialStatus: ResidentialStatus | null;
  /** When the user confirmed residentialStatus (set exactly when it is set). */
  residentialStatusConfirmedAt: string | null;
  /** Unconfirmed hint from a retired residential sub-category. Never used for estimates. */
  residentialStatusHint: ResidentialStatus | null;
  isPrepaid: boolean;
  hasNetMetering: boolean;
  status: ConnectionStatus;
  createdAt: string;
  updatedAt: string;
}

/**
 * The id is chosen by the caller (the service) before the record exists,
 * because the reference-number ciphertext is bound to it.
 */
/** Tariff-related fields default to "not confirmed", not prepaid, no net metering. */
type ConnectionTariffFields = "residentialStatus" | "residentialStatusConfirmedAt" | "residentialStatusHint" | "isPrepaid" | "hasNetMetering";
export const CONNECTION_TARIFF_DEFAULTS = {
  residentialStatus: null,
  residentialStatusConfirmedAt: null,
  residentialStatusHint: null,
  isPrepaid: false,
  hasNetMetering: false,
} as const satisfies Pick<ConnectionRecord, ConnectionTariffFields>;
export type NewConnectionRecord = Omit<ConnectionRecord, "userId" | "createdAt" | "updatedAt" | ConnectionTariffFields> &
  Partial<Pick<ConnectionRecord, ConnectionTariffFields>>;
export type ConnectionRecordPatch = Partial<Omit<NewConnectionRecord, "id">>;

/** Persistence shape — mirrors public.meters. */
export interface MeterRecord {
  id: string;
  connectionId: string;
  /** Denormalized owner (always equal to the connection's userId). */
  userId: string;
  serialNumber: string | null;
  meteringMode: MeteringMode;
  /** numeric(10,4) as a normalized string. Defaults to "1.0000". */
  multiplier: string;
  /** ISO date (YYYY-MM-DD) or null when unknown. */
  installedAt: string | null;
  /** ISO date (YYYY-MM-DD); null means this is the connection's active meter. */
  removedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type NewMeterRecord = Pick<MeterRecord, "serialNumber" | "meteringMode" | "multiplier" | "installedAt">;
/** Corrections a user may make to the active meter from the connection form. */
export type ActiveMeterPatch = Partial<Pick<MeterRecord, "meteringMode" | "multiplier">>;

export const DEFAULT_METER_MULTIPLIER = "1.0000";
