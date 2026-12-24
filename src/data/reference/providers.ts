import type { Provider } from "@/domain/providers/types";

/**
 * Electricity distribution companies in Pakistan — non-sensitive reference
 * data. IDs are fixed so the mock adapter and supabase/seed.sql stay in sync
 * (a unit test verifies seed.sql against this list).
 *
 * This list contains NO tariff information.
 */
export const PROVIDERS: readonly Provider[] = [
  { id: "b1000000-0000-4000-8000-000000000001", code: "LESCO", name: "Lahore Electric Supply Company", region: "Lahore", isActive: true, sortOrder: 10 },
  { id: "b1000000-0000-4000-8000-000000000002", code: "K-ELECTRIC", name: "K-Electric", region: "Karachi", isActive: true, sortOrder: 20 },
  { id: "b1000000-0000-4000-8000-000000000003", code: "FESCO", name: "Faisalabad Electric Supply Company", region: "Faisalabad", isActive: true, sortOrder: 30 },
  { id: "b1000000-0000-4000-8000-000000000004", code: "IESCO", name: "Islamabad Electric Supply Company", region: "Islamabad", isActive: true, sortOrder: 40 },
  { id: "b1000000-0000-4000-8000-000000000005", code: "MEPCO", name: "Multan Electric Power Company", region: "Multan", isActive: true, sortOrder: 50 },
  { id: "b1000000-0000-4000-8000-000000000006", code: "GEPCO", name: "Gujranwala Electric Power Company", region: "Gujranwala", isActive: true, sortOrder: 60 },
  { id: "b1000000-0000-4000-8000-000000000007", code: "HESCO", name: "Hyderabad Electric Supply Company", region: "Hyderabad", isActive: true, sortOrder: 70 },
  { id: "b1000000-0000-4000-8000-000000000008", code: "SEPCO", name: "Sukkur Electric Power Company", region: "Sukkur", isActive: true, sortOrder: 80 },
  { id: "b1000000-0000-4000-8000-000000000009", code: "PESCO", name: "Peshawar Electric Supply Company", region: "Peshawar", isActive: true, sortOrder: 90 },
  { id: "b1000000-0000-4000-8000-000000000010", code: "QESCO", name: "Quetta Electric Supply Company", region: "Quetta", isActive: true, sortOrder: 100 },
  // Added in Phase 3 (migration 0014). DESCO is deliberately not listed.
  { id: "b1000000-0000-4000-8000-000000000011", code: "TESCO", name: "Tribal Areas Electricity Supply Company", region: "Peshawar", isActive: true, sortOrder: 110 },
  { id: "b1000000-0000-4000-8000-000000000012", code: "HAZECO", name: "Hazara Electric Supply Company", region: "Abbottabad", isActive: true, sortOrder: 120 },
];
