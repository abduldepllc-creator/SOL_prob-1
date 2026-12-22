import type { AuthRepository } from "./auth-repository";
import type { BillFilter, BillRepository } from "./bill-repository";
import type { ConnectionRepository } from "./connection-repository";
import type { DocumentRepository } from "./document-repository";
import type { MeterRepository } from "./meter-repository";
import type { ProfileRepository } from "./profile-repository";
import type { ReadingRepository } from "./reading-repository";
import type { ProviderRepository, TariffCategoryRepository } from "./reference-repositories";

export type {
  AuthRepository,
  BillFilter,
  BillRepository,
  DocumentRepository,
  ReadingRepository,
  ConnectionRepository,
  MeterRepository,
  ProfileRepository,
  ProviderRepository,
  TariffCategoryRepository,
};

/** Everything a data adapter (mock now, Supabase in Phase 5) must provide. */
export interface Repositories {
  auth: AuthRepository;
  profiles: ProfileRepository;
  connections: ConnectionRepository;
  meters: MeterRepository;
  providers: ProviderRepository;
  tariffCategories: TariffCategoryRepository;
  readings: ReadingRepository;
  bills: BillRepository;
  documents: DocumentRepository;
}
