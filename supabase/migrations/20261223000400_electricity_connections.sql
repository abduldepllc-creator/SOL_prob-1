-- =============================================================================
-- BijliWise · Migration 0004 · Electricity connections
-- =============================================================================
-- A user can own many connections. Bills, meter readings, budgets, forecasts,
-- alerts and appliances (later phases) will reference electricity_connections
-- and carry a denormalized user_id so RLS policies stay simple and indexed.

create type public.meter_type as enum ('single_phase', 'three_phase');

-- Metering modes map to meter registers (standard -> total;
-- time_of_use -> peak + off_peak). 'net_metering' will be added with
-- ALTER TYPE ... ADD VALUE in the phase that introduces solar support.
create type public.metering_mode as enum ('standard', 'time_of_use');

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
  --   ciphertext  AES-256-GCM (versioned payload), key held only by the server
  --   fingerprint keyed HMAC-SHA256 of the normalized number (duplicate check)
  --   last4       for masked display
  -- The plaintext number is never stored.
  reference_number_ciphertext text not null
                              constraint electricity_connections_reference_ciphertext_format
                              check (reference_number_ciphertext ~ '^v[0-9]+\.'),
  reference_number_fingerprint text not null
                              constraint electricity_connections_reference_fingerprint_length
                              check (char_length(reference_number_fingerprint) between 32 and 128),
  reference_number_last4      text not null
                              constraint electricity_connections_reference_last4_format
                              check (reference_number_last4 ~ '^[A-Z0-9]{1,4}$'),

  meter_type                  public.meter_type not null,
  metering_mode               public.metering_mode not null default 'standard',
  sanctioned_load_kw          numeric(8, 2)
                              constraint electricity_connections_sanctioned_load_positive
                              check (sanctioned_load_kw is null or sanctioned_load_kw > 0),
  meter_multiplier            numeric(10, 4) not null default 1
                              constraint electricity_connections_meter_multiplier_positive
                              check (meter_multiplier > 0),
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
