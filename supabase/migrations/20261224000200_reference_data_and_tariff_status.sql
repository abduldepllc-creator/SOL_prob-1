-- =============================================================================
-- BijliWise · Migration 0014 · Reference data, residential status, bill MDI
-- =============================================================================
-- 1. Delivers providers and tariff categories through a migration, because
--    seed.sql does not run in production. Rows are inserted with
--    ON CONFLICT DO NOTHING, so a database that already has them (from the
--    seed) is unchanged. supabase/seed.sql keeps the same rows for local use.
--    Adds TESCO and HAZECO (S.R.O. 51(I)/2026 and 43(I)/2026 notify their
--    tariffs). DESCO is deliberately not added. No connection is ever moved
--    to a new provider automatically.
-- 2. Retires the three residential sub-categories (protected, non-protected,
--    lifeline) for NEW connections. Rows are kept (bills printed with them
--    keep their value). Existing connections move to "Residential" and the old
--    value is kept only as an unconfirmed hint.
-- 3. Records each connection's residential status as CONFIRMED BY THE USER
--    from their bill (never derived from history), plus prepaid and net
--    metering flags. Estimates need these; without them no estimate is shown.
-- 4. Adds bills.mdi_kw (maximum demand indicator printed on time-of-use bills).
--
-- Contains NO tariff rates.

-- --- 1. Providers and categories ----------------------------------------------
insert into public.providers (id, code, name, region, is_active, sort_order) values
  ('b1000000-0000-4000-8000-000000000001', 'LESCO',      'Lahore Electric Supply Company',          'Lahore',     true, 10),
  ('b1000000-0000-4000-8000-000000000002', 'K-ELECTRIC', 'K-Electric',                              'Karachi',    true, 20),
  ('b1000000-0000-4000-8000-000000000003', 'FESCO',      'Faisalabad Electric Supply Company',      'Faisalabad', true, 30),
  ('b1000000-0000-4000-8000-000000000004', 'IESCO',      'Islamabad Electric Supply Company',       'Islamabad',  true, 40),
  ('b1000000-0000-4000-8000-000000000005', 'MEPCO',      'Multan Electric Power Company',           'Multan',     true, 50),
  ('b1000000-0000-4000-8000-000000000006', 'GEPCO',      'Gujranwala Electric Power Company',       'Gujranwala', true, 60),
  ('b1000000-0000-4000-8000-000000000007', 'HESCO',      'Hyderabad Electric Supply Company',       'Hyderabad',  true, 70),
  ('b1000000-0000-4000-8000-000000000008', 'SEPCO',      'Sukkur Electric Power Company',           'Sukkur',     true, 80),
  ('b1000000-0000-4000-8000-000000000009', 'PESCO',      'Peshawar Electric Supply Company',        'Peshawar',   true, 90),
  ('b1000000-0000-4000-8000-000000000010', 'QESCO',      'Quetta Electric Supply Company',          'Quetta',     true, 100),
  ('b1000000-0000-4000-8000-000000000011', 'TESCO',      'Tribal Areas Electricity Supply Company', 'Peshawar',   true, 110),
  ('b1000000-0000-4000-8000-000000000012', 'HAZECO',     'Hazara Electric Supply Company',          'Abbottabad', true, 120)
on conflict (id) do nothing;

insert into public.tariff_categories (id, code, name, description, sector, is_active, sort_order) values
  ('c1000000-0000-4000-8000-000000000001', 'RESIDENTIAL',               'Residential',                 'Domestic household supply. Use this if you are unsure which residential sub-category applies.', 'residential',      true, 10),
  ('c1000000-0000-4000-8000-000000000002', 'RESIDENTIAL_PROTECTED',     'Residential — Protected',     'Residential consumers shown as "protected" on their bill.',                                     'residential',      true, 20),
  ('c1000000-0000-4000-8000-000000000003', 'RESIDENTIAL_NON_PROTECTED', 'Residential — Non-protected', 'Residential consumers shown as "non-protected" / "unprotected" on their bill.',                  'residential',      true, 30),
  ('c1000000-0000-4000-8000-000000000004', 'RESIDENTIAL_LIFELINE',      'Residential — Lifeline',      'Residential lifeline consumers as shown on their bill.',                                         'residential',      true, 40),
  ('c1000000-0000-4000-8000-000000000006', 'COMMERCIAL',                'Commercial',                  'Shops, offices and other commercial premises.',                                                  'commercial',       true, 60),
  ('c1000000-0000-4000-8000-000000000007', 'GENERAL_SERVICES',          'General Services',            'Institutions and public-service premises.',                                                      'general_services', true, 70),
  ('c1000000-0000-4000-8000-000000000008', 'INDUSTRIAL',                'Industrial',                  'Industrial supply.',                                                                             'industrial',       true, 80),
  ('c1000000-0000-4000-8000-000000000009', 'AGRICULTURAL',              'Agricultural',                'Agricultural supply such as tube-wells.',                                                        'agricultural',     true, 90),
  ('c1000000-0000-4000-8000-000000000010', 'OTHER',                     'Other / not sure',            'Choose this if your bill shows a category not listed here.',                                     'other',            true, 100)
on conflict (id) do nothing;

-- Protected / non-protected / lifeline is a STATUS that can change month to
-- month, not a category. Retired for new connections; rows kept.
update public.tariff_categories
   set is_active = false
 where id in ('c1000000-0000-4000-8000-000000000002',
              'c1000000-0000-4000-8000-000000000003',
              'c1000000-0000-4000-8000-000000000004');

-- --- 3. Residential status on the connection ---------------------------------------
-- Definitions (S.R.O. 46(I)/2026 Annex-V, Part-II A-1; same wording expected
-- in every XWDISCO notice): lifeline = single-phase, sanctioned load up to
-- 1 kW, non-ToU, max of last 12 months and current month <= 100 units;
-- protected = non-ToU, <= 200 kWh per month consistently for the past 6
-- months; everyone else non-ToU is unprotected. The app does NOT decide this:
-- the user confirms what their bill shows.
create type public.residential_status as enum ('lifeline', 'protected', 'unprotected');

alter table public.electricity_connections
  add column residential_status public.residential_status,
  add column residential_status_confirmed_at timestamptz,
  add column residential_status_hint public.residential_status,
  add column is_prepaid boolean not null default false,
  add column has_net_metering boolean not null default false,
  add constraint electricity_connections_residential_status_confirmed
    check ((residential_status is null) = (residential_status_confirmed_at is null));

comment on column public.electricity_connections.residential_status is
  'Lifeline / protected / unprotected as CONFIRMED BY THE USER from their bill. Null = not confirmed: no estimate.';
comment on column public.electricity_connections.residential_status_confirmed_at is
  'When the user confirmed residential_status. Required exactly when residential_status is set.';
comment on column public.electricity_connections.residential_status_hint is
  'Unconfirmed hint carried over from a retired residential sub-category. Never used for estimates.';
comment on column public.electricity_connections.is_prepaid is
  'Prepaid connection (user-declared). No estimate is shown for prepaid connections.';
comment on column public.electricity_connections.has_net_metering is
  'Net-metered connection (user-declared). No estimate is shown for net-metered connections.';

-- Existing connections on a retired sub-category move to Residential; the old
-- value survives only as a hint the user must confirm.
update public.electricity_connections c
   set residential_status_hint = case c.tariff_category_id
         when 'c1000000-0000-4000-8000-000000000002' then 'protected'::public.residential_status
         when 'c1000000-0000-4000-8000-000000000003' then 'unprotected'::public.residential_status
         when 'c1000000-0000-4000-8000-000000000004' then 'lifeline'::public.residential_status
       end,
       tariff_category_id = 'c1000000-0000-4000-8000-000000000001'
 where c.tariff_category_id in ('c1000000-0000-4000-8000-000000000002',
                                'c1000000-0000-4000-8000-000000000003',
                                'c1000000-0000-4000-8000-000000000004');

-- --- 4. Maximum demand on bills -----------------------------------------------------
alter table public.bills
  add column mdi_kw numeric(8, 2)
    constraint bills_mdi_kw_non_negative check (mdi_kw is null or mdi_kw >= 0);

comment on column public.bills.mdi_kw is
  'Maximum demand indicator (kW) printed on a time-of-use bill. Used for the ToU fixed charge; null = not given.';

-- Same column-level pattern as migration 0008.
grant insert (mdi_kw), update (mdi_kw) on public.bills to authenticated;
