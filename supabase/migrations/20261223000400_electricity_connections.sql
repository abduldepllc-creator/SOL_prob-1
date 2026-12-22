-- =============================================================================
-- BijliWise · Migration 0004 · Electricity connections
-- =============================================================================
-- A user can own many connections. Bills, meter readings, budgets, forecasts,
-- alerts and appliances (later phases) will reference electricity_connections
-- and carry a denormalized user_id so RLS policies stay simple and indexed.

create type public.meter_type as enum ('single_phase', 'three_phase');

-- How consumption is recorded (metering mode) and the multiplying factor
-- belong to the physical meter, not the connection: see public.meters
-- (20261223000600_meters.sql).

create type public.connection_status as enum ('active', 'inactive');

create table public.electricity_connections (
  id                          uuid primary key default gen_random_uuid(),
  user_id                     uuid not null
                              references public.profiles (id) on delete cascade,
  provider_id                 uuid not null
                              references public.providers (id) on delete restrict,
  tariff_category_id          uuid not null
                              references public.tariff_categories (id) on delete restrict,
  nickname                    text not null
                              constraint electricity_connections_nickname_length
                              check (char_length(btrim(nickname)) between 1 and 60),

  -- Consumer reference number, protected at the application layer:
  --   ciphertext  "v1.<kid>.<iv>.<tag>.<ct>" (base64url parts): AES-256-GCM,
  --               96-bit IV, 128-bit tag, bound (AAD) to user_id + id. The
  --               ct part is 8-32 chars because a normalized reference
  --               number is 6-24 characters. A new payload version or length
  --               needs a new migration that relaxes this check.
  --   fingerprint keyed HMAC-SHA256 of the normalized number (duplicate
  --               check), base64url, exactly 43 characters
  --   fingerprint_key_version  id of the HMAC key that produced it
  --   last4       for masked display
  -- The plaintext number is never stored.
  reference_number_ciphertext text not null
                              constraint electricity_connections_reference_ciphertext_format
                              check (reference_number_ciphertext ~
                                '^v1\.[a-z0-9][a-z0-9_-]{0,31}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{8,32}$'),
  reference_number_fingerprint text not null
                              constraint electricity_connections_reference_fingerprint_format
                              check (reference_number_fingerprint ~ '^[A-Za-z0-9_-]{43}$'),
  reference_number_fingerprint_key_version text not null
                              constraint electricity_connections_reference_fingerprint_key_version_format
                              check (reference_number_fingerprint_key_version ~ '^[a-z0-9][a-z0-9_-]{0,31}$'),
  reference_number_last4      text not null
                              constraint electricity_connections_reference_last4_format
                              check (reference_number_last4 ~ '^[A-Z0-9]{1,4}$'),

  -- Electrical supply of the connection (not of a particular meter device).
  meter_type                  public.meter_type not null,
  sanctioned_load_kw          numeric(8, 2)
                              constraint electricity_connections_sanctioned_load_positive
                              check (sanctioned_load_kw is null or sanctioned_load_kw > 0),
  status                      public.connection_status not null default 'active',
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),

  -- The same user cannot add the same reference number twice. Different users
  -- may track the same physical connection (e.g. family members).
  constraint electricity_connections_user_reference_unique
    unique (user_id, reference_number_fingerprint),
  -- Lets child tables use composite FKs (connection_id, user_id) so a child
  -- row can never point at another user's connection.
  constraint electricity_connections_id_user_unique unique (id, user_id)
);

-- Lock the table down immediately, in the same migration that creates it.
-- Supabase's default privileges grant ALL on new public tables to anon and
-- authenticated; without this, the table would be readable and writable
-- through the API until a later migration ran. Grants and policies are added
-- deliberately in 20261223000500_row_level_security.sql.
alter table public.electricity_connections enable row level security;
revoke all on public.electricity_connections from anon, authenticated;

comment on table public.electricity_connections is
  'User-owned electricity connections. Protected by RLS; reference numbers are stored encrypted.';

create index electricity_connections_user_status_idx
  on public.electricity_connections (user_id, status, created_at);
create index electricity_connections_provider_idx
  on public.electricity_connections (provider_id);
create index electricity_connections_tariff_category_idx
  on public.electricity_connections (tariff_category_id);

create trigger electricity_connections_set_updated_at
  before update on public.electricity_connections
  for each row execute function public.set_updated_at();

-- Ownership can never be transferred by an UPDATE (defence in depth on top of RLS).
create or replace function public.prevent_owner_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'user_id cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger electricity_connections_prevent_owner_change
  before update on public.electricity_connections
  for each row execute function public.prevent_owner_change();
