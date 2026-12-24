-- =============================================================================
-- BijliWise · Reference seed data (non-sensitive)
-- =============================================================================
-- Loaded by `supabase db reset` (local) and by the setup guide for hosted
-- projects. Idempotent: safe to run more than once.
--
-- Contains ONLY providers and tariff categories. No users, no bills and NO
-- TARIFF RATES. Rates will be added in a later phase only with a cited,
-- verified source.
--
-- The IDs below must match src/data/reference/*.ts (enforced by a unit test).
-- Tariff categories describe the billing class only. Time-of-use is recorded
-- on the meter (meters.metering_mode), never as a category; ID ...0005
-- (formerly RESIDENTIAL_TOU) is retired and must not be reused.
--
-- Since migration 0014 the same rows are delivered by a migration (the seed
-- does not run in production). The protected / non-protected / lifeline
-- sub-categories (...0002-0004) are retired (is_active = false, rows kept):
-- that status is confirmed per connection (residential_status) instead.

insert into public.providers (id, code, name, region, is_active, sort_order) values
  ('b1000000-0000-4000-8000-000000000001', 'LESCO',      'Lahore Electric Supply Company',     'Lahore',     true, 10),
  ('b1000000-0000-4000-8000-000000000002', 'K-ELECTRIC', 'K-Electric',                         'Karachi',    true, 20),
  ('b1000000-0000-4000-8000-000000000003', 'FESCO',      'Faisalabad Electric Supply Company', 'Faisalabad', true, 30),
  ('b1000000-0000-4000-8000-000000000004', 'IESCO',      'Islamabad Electric Supply Company',  'Islamabad',  true, 40),
  ('b1000000-0000-4000-8000-000000000005', 'MEPCO',      'Multan Electric Power Company',      'Multan',     true, 50),
  ('b1000000-0000-4000-8000-000000000006', 'GEPCO',      'Gujranwala Electric Power Company',  'Gujranwala', true, 60),
  ('b1000000-0000-4000-8000-000000000007', 'HESCO',      'Hyderabad Electric Supply Company',  'Hyderabad',  true, 70),
  ('b1000000-0000-4000-8000-000000000008', 'SEPCO',      'Sukkur Electric Power Company',      'Sukkur',     true, 80),
  ('b1000000-0000-4000-8000-000000000009', 'PESCO',      'Peshawar Electric Supply Company',   'Peshawar',   true, 90),
  ('b1000000-0000-4000-8000-000000000010', 'QESCO',      'Quetta Electric Supply Company',     'Quetta',     true, 100),
  ('b1000000-0000-4000-8000-000000000011', 'TESCO',      'Tribal Areas Electricity Supply Company', 'Peshawar', true, 110),
  ('b1000000-0000-4000-8000-000000000012', 'HAZECO',     'Hazara Electric Supply Company',     'Abbottabad', true, 120)
on conflict (id) do update set
  code       = excluded.code,
  name       = excluded.name,
  region     = excluded.region,
  is_active  = excluded.is_active,
  sort_order = excluded.sort_order;

insert into public.tariff_categories (id, code, name, description, sector, is_active, sort_order) values
  ('c1000000-0000-4000-8000-000000000001', 'RESIDENTIAL',               'Residential',                 'Domestic household supply. Use this if you are unsure which residential sub-category applies.', 'residential',      true, 10),
  ('c1000000-0000-4000-8000-000000000002', 'RESIDENTIAL_PROTECTED',     'Residential — Protected',     'Residential consumers shown as "protected" on their bill.',                                     'residential',      false, 20),
  ('c1000000-0000-4000-8000-000000000003', 'RESIDENTIAL_NON_PROTECTED', 'Residential — Non-protected', 'Residential consumers shown as "non-protected" / "unprotected" on their bill.',                  'residential',      false, 30),
  ('c1000000-0000-4000-8000-000000000004', 'RESIDENTIAL_LIFELINE',      'Residential — Lifeline',      'Residential lifeline consumers as shown on their bill.',                                         'residential',      false, 40),
  ('c1000000-0000-4000-8000-000000000006', 'COMMERCIAL',                'Commercial',                  'Shops, offices and other commercial premises.',                                                  'commercial',       true, 60),
  ('c1000000-0000-4000-8000-000000000007', 'GENERAL_SERVICES',          'General Services',            'Institutions and public-service premises.',                                                      'general_services', true, 70),
  ('c1000000-0000-4000-8000-000000000008', 'INDUSTRIAL',                'Industrial',                  'Industrial supply.',                                                                             'industrial',       true, 80),
  ('c1000000-0000-4000-8000-000000000009', 'AGRICULTURAL',              'Agricultural',                'Agricultural supply such as tube-wells.',                                                        'agricultural',     true, 90),
  ('c1000000-0000-4000-8000-000000000010', 'OTHER',                     'Other / not sure',            'Choose this if your bill shows a category not listed here.',                                     'other',            true, 100)
on conflict (id) do update set
  code        = excluded.code,
  name        = excluded.name,
  description = excluded.description,
  sector      = excluded.sector,
  is_active   = excluded.is_active,
  sort_order  = excluded.sort_order;
