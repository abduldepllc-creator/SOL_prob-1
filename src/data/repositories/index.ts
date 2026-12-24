import type { AlertDismissalRepository } from "./alert-dismissal-repository";
import type { AuthRepository } from "./auth-repository";
import type { BillFilter, BillRepository } from "./bill-repository";
import type { BudgetRepository } from "./budget-repository";
import type { ConnectionRepository } from "./connection-repository";
import type { DocumentRepository } from "./document-repository";
import type { MeterRepository } from "./meter-repository";
import type { NextReadingDateRepository } from "./next-reading-repository";
import type { ProfileRepository } from "./profile-repository";
import type { ReadingRepository } from "./reading-repository";
import type { ProviderRepository, TariffCategoryRepository, TariffRepository } from "./reference-repositories";

export type {
  AlertDismissalRepository,
  AuthRepository,
  BillFilter,
  BillRepository,
  BudgetRepository,
  DocumentRepository,
  ReadingRepository,
  ConnectionRepository,
  MeterRepository,
  NextReadingDateRepository,
  ProfileRepository,
  ProviderRepository,
  TariffCategoryRepository,
  TariffRepository,
};

/** Everything a data adapter (mock now, Supabase in Phase 5) must provide. */
export interface Repositories {
  auth: AuthRepository;
  profiles: ProfileRepository;
  connections: ConnectionRepository;
  meters: MeterRepository;
  providers: ProviderRepository;
  tariffCategories: TariffCategoryRepository;
  tariffs: TariffRepository;
  readings: ReadingRepository;
  bills: BillRepository;
  documents: DocumentRepository;
  budgets: BudgetRepository;
  nextReadings: NextReadingDateRepository;
  alertDismissals: AlertDismissalRepository;
}
