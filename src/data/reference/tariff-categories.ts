import type { TariffCategory } from "@/domain/providers/types";

/**
 * Tariff *categories* — how a connection is classified on the bill. These are
 * labels only: no rates, slabs or charges. The bill remains the source of
 * truth for a connection's category; users pick the closest match.
 *
 * Categories never encode *how a meter records consumption*: time-of-use is
 * the meter's meteringMode (the single source of truth), so there is no
 * "Time of Use" category. ID ...0005 was RESIDENTIAL_TOU and is retired.
 *
 * Protected / non-protected / lifeline are retired (isActive: false, kept for
 * bills that printed them): that status can change month to month, so it is
 * confirmed per connection (residentialStatus) instead. Migration 0014.
 *
 * IDs are fixed so the mock adapter and supabase/seed.sql stay in sync.
 */
export const TARIFF_CATEGORIES: readonly TariffCategory[] = [
  { id: "c1000000-0000-4000-8000-000000000001", code: "RESIDENTIAL", name: "Residential", description: "Domestic household supply. Use this if you are unsure which residential sub-category applies.", sector: "residential", isActive: true, sortOrder: 10 },
  { id: "c1000000-0000-4000-8000-000000000002", code: "RESIDENTIAL_PROTECTED", name: "Residential — Protected", description: "Residential consumers shown as \"protected\" on their bill.", sector: "residential", isActive: false, sortOrder: 20 },
  { id: "c1000000-0000-4000-8000-000000000003", code: "RESIDENTIAL_NON_PROTECTED", name: "Residential — Non-protected", description: "Residential consumers shown as \"non-protected\" / \"unprotected\" on their bill.", sector: "residential", isActive: false, sortOrder: 30 },
  { id: "c1000000-0000-4000-8000-000000000004", code: "RESIDENTIAL_LIFELINE", name: "Residential — Lifeline", description: "Residential lifeline consumers as shown on their bill.", sector: "residential", isActive: false, sortOrder: 40 },
  { id: "c1000000-0000-4000-8000-000000000006", code: "COMMERCIAL", name: "Commercial", description: "Shops, offices and other commercial premises.", sector: "commercial", isActive: true, sortOrder: 60 },
  { id: "c1000000-0000-4000-8000-000000000007", code: "GENERAL_SERVICES", name: "General Services", description: "Institutions and public-service premises.", sector: "general_services", isActive: true, sortOrder: 70 },
  { id: "c1000000-0000-4000-8000-000000000008", code: "INDUSTRIAL", name: "Industrial", description: "Industrial supply.", sector: "industrial", isActive: true, sortOrder: 80 },
  { id: "c1000000-0000-4000-8000-000000000009", code: "AGRICULTURAL", name: "Agricultural", description: "Agricultural supply such as tube-wells.", sector: "agricultural", isActive: true, sortOrder: 90 },
  { id: "c1000000-0000-4000-8000-000000000010", code: "OTHER", name: "Other / not sure", description: "Choose this if your bill shows a category not listed here.", sector: "other", isActive: true, sortOrder: 100 },
];
