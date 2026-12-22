import type { AuthRepository } from "./auth-repository";
import type { ConnectionRepository } from "./connection-repository";
import type { ProfileRepository } from "./profile-repository";
import type { ProviderRepository, TariffCategoryRepository } from "./reference-repositories";

export type { AuthRepository, ConnectionRepository, ProfileRepository, ProviderRepository, TariffCategoryRepository };

/** Everything a data adapter (mock now, Supabase in Phase 5) must provide. */
export interface Repositories {
  auth: AuthRepository;
  profiles: ProfileRepository;
  connections: ConnectionRepository;
  providers: ProviderRepository;
  tariffCategories: TariffCategoryRepository;
}
