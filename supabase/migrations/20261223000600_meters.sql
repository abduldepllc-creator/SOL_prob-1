-- =============================================================================
-- BijliWise · Migration 0006 · Meters
-- =============================================================================
-- A meter is the physical device that records a connection's consumption.
-- A connection has many meters over time (replacements) but at most ONE
-- active meter (removed_at is null). Meter readings (later phases) will
-- reference a meter and store one value per register.
--
-- metering_mode is the single source of truth for time-of-use: tariff
-- categories never encode it. meter_type (supply phase) and sanctioned load
-- stay on the connection.

-- Metering modes map to meter registers (standard -> total;
-- time_of_use -> peak + off_peak). 'net_metering' will be added with
-- ALTER TYPE ... ADD VALUE in the phase that introduces solar support.
create type public.metering_mode as enum ('standard', 'time_of_use');

create table public.meters (
  id             uuid primary key default gen_random_uuid(),
  connection_id  uuid not null,
  -- Denormalized owner so RLS stays simple and indexed. The composite foreign
  -- key below guarantees it always equals the connection's owner.
  user_id        uuid not null,
  serial_number  text
                 constraint meters_serial_number_format
                 check (serial_number is null or serial_number ~ '^[A-Za-z0-9][A-Za-z0-9 /-]{0,39}$'),
  metering_mode  public.metering_mode not null default 'standard',
  multiplier     numeric(10, 4) not null default 1
                 constraint meters_multiplier_positive check (multiplier > 0),
  installed_at   date,
  removed_at     date,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  constraint meters_connection_owner_fk
    foreign key (connection_id, user_id)
    references public.electricity_connections (id, user_id)
    on delete cascade,
  constraint meters_removed_after_installed
    check (removed_at is null or installed_at is null or removed_at >= installed_at),
  -- Lets meter readings use a composite FK (meter_id, connection_id).
  constraint meters_id_connection_unique unique (id, connection_id)
);

-- Lock the table down immediately (see 20261223000200_profiles.sql).
alter table public.meters enable row level security;
revoke all on public.meters from anon, authenticated;

comment on table public.meters is
  'Physical meters of a connection over time; at most one active (removed_at is null). Protected by RLS.';
comment on column public.meters.metering_mode is
  'How consumption is registered. The only source of truth for time-of-use.';
comment on column public.meters.multiplier is
  'Multiplying factor printed on the bill for this meter (usually 1).';
comment on column public.meters.installed_at is
  'Date the meter was installed; null when unknown (e.g. the meter in place when the connection was added).';
comment on column public.meters.removed_at is
  'Date the meter was removed or replaced; null for the active meter.';

-- At most one active meter per connection.
create unique index meters_one_active_per_connection
  on public.meters (connection_id) where removed_at is null;
create index meters_user_idx on public.meters (user_id);
create index meters_connection_installed_idx on public.meters (connection_id, installed_at);

create trigger meters_set_updated_at
  before update on public.meters
  for each row execute function public.set_updated_at();

-- A meter can never be moved to another connection or owner.
create or replace function public.prevent_meter_reassignment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.connection_id is distinct from old.connection_id or new.user_id is distinct from old.user_id then
    raise exception 'connection_id and user_id of a meter cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger meters_prevent_reassignment
  before update on public.meters
  for each row execute function public.prevent_meter_reassignment();

-- Every new connection must get its first, active meter in the SAME
-- transaction (checked at commit), so a connection never exists without one.
create or replace function public.ensure_connection_has_active_meter()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.electricity_connections c where c.id = new.id)
     and not exists (
       select 1 from public.meters m where m.connection_id = new.id and m.removed_at is null
     ) then
    raise exception 'electricity connection % must be created together with its active meter', new.id
      using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger electricity_connections_require_active_meter
  after insert on public.electricity_connections
  deferrable initially deferred
  for each row execute function public.ensure_connection_has_active_meter();

-- -----------------------------------------------------------------------------
-- Privileges and policies: owners read, add and correct their own meters.
-- Meters are not deleted individually (set removed_at); they are removed with
-- their connection (ON DELETE CASCADE).
-- -----------------------------------------------------------------------------
grant select on public.meters to authenticated;
-- Column-level, so clients cannot forge id, created_at or updated_at.
grant insert (connection_id, user_id, serial_number, metering_mode, multiplier, installed_at, removed_at)
  on public.meters to authenticated;
grant update (serial_number, metering_mode, multiplier, installed_at, removed_at)
  on public.meters to authenticated;

create policy "meters: owner can read"
  on public.meters for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "meters: owner can insert"
  on public.meters for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy "meters: owner can update"
  on public.meters for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
