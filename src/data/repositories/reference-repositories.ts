import type { Provider, TariffCategory } from "@/domain/providers/types";
import type { TariffData } from "@/domain/tariffs/types";

/** Read-only reference data. Readable by everyone; writable only via migrations/seeds. */
export interface ProviderRepository {
  listActive(): Promise<Provider[]>;
  getById(id: string): Promise<Provider | null>;
}

export interface TariffCategoryRepository {
  listActive(): Promise<TariffCategory[]>;
  getById(id: string): Promise<TariffCategory | null>;
}

/**
 * Tariff reference data (migration 0015). Read-only.
 *
 * The Supabase adapter (Phase 5) reads with the signed-in user's credentials,
 * so row level security returns APPROVED rows only. The mock returns every
 * row, drafts included, so callers must (and do) filter: the estimate service
 * and the engine both ignore anything not approved.
 */
export interface TariffRepository {
  /** Versions (with charges) of one provider, adjustments that list it, all tax rules, and their sources. */
  loadForProvider(providerId: string): Promise<TariffData>;
}
