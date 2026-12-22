import type { Provider, TariffCategory } from "@/domain/providers/types";

/** Read-only reference data. Readable by everyone; writable only via migrations/seeds. */
export interface ProviderRepository {
  listActive(): Promise<Provider[]>;
  getById(id: string): Promise<Provider | null>;
}

export interface TariffCategoryRepository {
  listActive(): Promise<TariffCategory[]>;
  getById(id: string): Promise<TariffCategory | null>;
}
