-- =============================================================================
-- BijliWise · Migration 0003 · Reference data: providers and tariff categories
-- =============================================================================
-- Non-sensitive lookup tables. Readable by everyone, writable only through
-- migrations / seed scripts (no INSERT/UPDATE/DELETE policies are granted).
--
-- IMPORTANT: these tables hold NO tariff rates. Rates, slabs and charges are
-- added in a later phase as separately versioned, source-verified data
-- (tariff_versions, tariff_slabs, tariff_charges) that reference these rows.

-- -----------------------------------------------------------------------------
-- Electricity providers (distribution companies)
-- -----------------------------------------------------------------------------
create table public.providers (
  id          uuid primary key default gen_random_uuid(),
  code        text not null
              constraint providers_code_format check (code ~ '^[A-Z][A-Z0-9-]{1,19}$'),
  name        text not null
              constraint providers_name_length check (char_length(name) between 2 and 120),
  region      text not null default '',
  is_active   boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint providers_code_unique unique (code)
);

-- Lock the table down immediately, in the same migration that creates it.
-- Supabase's default privileges grant ALL on new public tables to anon and
-- authenticated; without this, the table would be readable and writable
-- through the API until a later migration ran. Grants and policies are added
-- deliberately in 20261223000500_row_level_security.sql.
alter table public.providers enable row level security;
revoke all on public.providers from anon, authenticated;

comment on table public.providers is
  'Electricity distribution companies. Reference data only — contains no tariff information.';

create index providers_active_sort_idx on public.providers (is_active, sort_order);

create trigger providers_set_updated_at
  before update on public.providers
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Tariff categories (classification labels, not prices)
-- -----------------------------------------------------------------------------
create type public.tariff_sector as enum (
  'residential',
  'commercial',
  'general_services',
  'industrial',
  'agricultural',
  'other'
);

create table public.tariff_categories (
  id           uuid primary key default gen_random_uuid(),
  code         text not null
               constraint tariff_categories_code_format check (code ~ '^[A-Z][A-Z0-9_]{1,39}$'),
  name         text not null
               constraint tariff_categories_name_length check (char_length(name) between 2 and 120),
  description  text not null default '',
  sector       public.tariff_sector not null,
  is_active    boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint tariff_categories_code_unique unique (code)
);

-- Lock the table down immediately, in the same migration that creates it.
-- Supabase's default privileges grant ALL on new public tables to anon and
-- authenticated; without this, the table would be readable and writable
-- through the API until a later migration ran. Grants and policies are added
-- deliberately in 20261223000500_row_level_security.sql.
alter table public.tariff_categories enable row level security;
revoke all on public.tariff_categories from anon, authenticated;

comment on table public.tariff_categories is
  'How a connection is classified on its bill (e.g. residential, commercial). Labels only — no rates. '
  'Time-of-use is a meter property (meters.metering_mode), never a category.';

create index tariff_categories_active_sort_idx on public.tariff_categories (is_active, sort_order);

create trigger tariff_categories_set_updated_at
  before update on public.tariff_categories
  for each row execute function public.set_updated_at();
