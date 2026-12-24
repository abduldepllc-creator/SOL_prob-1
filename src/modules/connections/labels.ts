import type { ConnectionStatus, MeterRegisterKind, MeterType, MeteringMode, ResidentialStatus } from "@/domain/connections/types";

/** Human-readable labels (English). Centralized so translation can be added later. */
export const METER_TYPE_LABELS: Record<MeterType, string> = {
  single_phase: "Single-phase",
  three_phase: "Three-phase",
};

export const METERING_MODE_LABELS: Record<MeteringMode, string> = {
  standard: "Standard",
  time_of_use: "Time of use (peak / off-peak)",
};

export const METERING_MODE_SHORT_LABELS: Record<MeteringMode, string> = {
  standard: "Standard",
  time_of_use: "TOU",
};

export const STATUS_LABELS: Record<ConnectionStatus, string> = {
  active: "Active",
  inactive: "Inactive",
};

export const REGISTER_LABELS: Record<MeterRegisterKind, string> = {
  total: "Total",
  peak: "Peak",
  off_peak: "Off-peak",
  import: "Import",
  export: "Export",
};

export const RESIDENTIAL_STATUS_LABELS: Record<ResidentialStatus, string> = {
  lifeline: "Lifeline",
  protected: "Protected",
  unprotected: "Unprotected (non-protected)",
};
