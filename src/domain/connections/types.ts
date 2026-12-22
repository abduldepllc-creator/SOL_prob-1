/**
 * Electricity connection domain model.
 *
 * Metering is modelled as two independent attributes so later phases can add
 * time-of-use and solar/net-metering behaviour without reshaping connections:
 *   - meterType:     electrical supply (single- or three-phase)
 *   - meteringMode:  how consumption is registered and billed
 * Each metering mode maps to the set of meter *registers* a reading will need
 * (Phase 2 stores one reading value per register).
 */

export const METER_TYPES = ["single_phase", "three_phase"] as const;
export type MeterType = (typeof METER_TYPES)[number];

/**
 * Phase 1 supports "standard" and records "time_of_use" for future use.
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
 * Storage keeps three derived values (mirrors the database columns):
 *  - ciphertext: AES-256-GCM, decryptable only with the server key
 *  - fingerprint: keyed HMAC used for duplicate detection
 *  - last4: for masked display
 */
export interface ProtectedReferenceNumber {
  ciphertext: string;
  fingerprint: string;
  last4: string;
}

/** Persistence shape — mirrors public.electricity_connections. */
export interface ConnectionRecord {
  id: string;
  userId: string;
  providerId: string;
  tariffCategoryId: string;
  nickname: string;
  referenceNumber: ProtectedReferenceNumber;
  meterType: MeterType;
  meteringMode: MeteringMode;
  /** numeric(8,2) as a normalized string, or null when unknown. */
  sanctionedLoadKw: string | null;
  /** numeric(10,4) as a normalized string. Defaults to "1.0000". */
  meterMultiplier: string;
  status: ConnectionStatus;
  createdAt: string;
  updatedAt: string;
}

export type NewConnectionRecord = Omit<ConnectionRecord, "id" | "userId" | "createdAt" | "updatedAt">;
export type ConnectionRecordPatch = Partial<NewConnectionRecord>;

export const DEFAULT_METER_MULTIPLIER = "1.0000";
