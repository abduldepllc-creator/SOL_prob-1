/**
 * Reference data. Providers and tariff categories describe *who* supplies
 * electricity and *how* a connection is classified. They carry no tariff
 * rates — rates arrive later as separately versioned, source-verified data.
 */

/** Mirrors public.providers. */
export interface Provider {
  id: string;
  /** Short, stable code shown on bills, e.g. "LESCO". */
  code: string;
  name: string;
  /** Headquarters city / general service region (informational only). */
  region: string;
  isActive: boolean;
  sortOrder: number;
}

export const TARIFF_SECTORS = [
  "residential",
  "commercial",
  "general_services",
  "industrial",
  "agricultural",
  "other",
] as const;
export type TariffSector = (typeof TARIFF_SECTORS)[number];

/** Mirrors public.tariff_categories. A classification label, not a price list. */
export interface TariffCategory {
  id: string;
  code: string;
  name: string;
  description: string;
  sector: TariffSector;
  isActive: boolean;
  sortOrder: number;
}
