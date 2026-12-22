-- =============================================================================
-- BijliWise · Migration 0007 · Meter readings (append-only)
-- =============================================================================
-- A reading belongs to a METER (never directly to a connection only) and holds
-- one value per register of that meter (standard -> total; time_of_use ->
-- peak + off_peak). These are the user's own readings; readings printed on a
-- bill are stored with the bill (migration 0008) and never mixed with these.
--
-- History is append-only:
--   * clients get SELECT and column-limited INSERT only (no UPDATE/DELETE);
--   * triggers additionally refuse UPDATE and any DELETE that is not a cascade
--     (connection or account deletion), even for privileged roles;
--   * a correction is a NEW reading with supersedes_id pointing at the old
--     one; the old reading stays in history. Each reading can be superseded
--     at most once (unique), so corrections form a chain.

create type public.meter_register as enum ('total', 'peak', 'off_peak');
create type public.reading_kind   as enum ('regular', 'opening', 'closing');
create type public.reading_source as enum ('manual_entry', 'meter_replacement', 'correction');
create type public.reading_status as enum ('confirmed', 'unconfirmed');

comment on type public.meter_register is
  'Meter registers. ''import''/''export'' are added with ALTER TYPE when net metering arrives.';

create table public.meter_readings (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null,
  connection_id      uuid not null,
  meter_id           uuid not null,
  read_at            timestamptz not null,
  kind               public.reading_kind not null default 'regular',
  source             public.reading_source not null default 'manual_entry',
  status             public.reading_status not null default 'confirmed',
  supersedes_id      uuid,
  correction_reason  text
                     constraint meter_readings_correction_reason_length
                     check (correction_reason is null or char_length(btrim(correction_reason)) between 1 and 300),
  notes              text
                     constraint meter_readings_notes_length check (notes is null or char_length(notes) <= 500),
  created_at         timestamptz not null default now(),

  -- The connection belongs to the same user (blocks linking to another user's connection).
  constraint meter_readings_connection_owner_fk
    foreign key (connection_id, user_id)
    references public.electricity_connections (id, user_id)
    on delete cascade,
  -- The meter belongs to that connection (blocks linking to another user's meter).
  constraint meter_readings_meter_fk
    foreign key (meter_id, connection_id)
    references public.meters (id, connection_id)
    on delete cascade,
  -- A correction supersedes a reading of the SAME meter.
  constraint meter_readings_supersedes_fk
    foreign key (supersedes_id, meter_id)
    references public.meter_readings (id, meter_id)
    on delete cascade,
  constraint meter_readings_supersedes_once unique (supersedes_id),
  constraint meter_readings_not_self check (supersedes_id is distinct from id),
  constraint meter_readings_correction_shape
    check (supersedes_id is null or (source = 'correction' and correction_reason is not null)),
  constraint meter_readings_id_meter_unique unique (id, meter_id),
  constraint meter_readings_id_user_unique unique (id, user_id),
  constraint meter_readings_id_connection_unique unique (id, connection_id)
);

-- Lock the table down immediately (Supabase default privileges grant ALL).
alter table public.meter_readings enable row level security;
revoke all on public.meter_readings from anon, authenticated;

comment on table public.meter_readings is
  'User-submitted meter readings. Append-only; corrections supersede. Protected by RLS.';
comment on column public.meter_readings.status is
  'Only confirmed, non-superseded readings are used in usage calculations.';

create index meter_readings_meter_time_idx on public.meter_readings (meter_id, read_at);
create index meter_readings_connection_time_idx on public.meter_readings (connection_id, read_at);
create index meter_readings_user_idx on public.meter_readings (user_id);

create table public.reading_register_values (
  reading_id   uuid not null,
  user_id      uuid not null,
  register     public.meter_register not null,
  value        numeric(12, 2) not null
               constraint reading_register_values_non_negative check (value >= 0),
  -- The dial passed its maximum and restarted since the previous reading.
  rolled_over  boolean not null default false,
  dial_digits  smallint,

  primary key (reading_id, register),
  constraint reading_register_values_reading_fk
    foreign key (reading_id, user_id)
    references public.meter_readings (id, user_id)
    on delete cascade,
  constraint reading_register_values_rollover_digits
    check ((rolled_over and dial_digits between 4 and 9) or (not rolled_over and dial_digits is null))
);

alter table public.reading_register_values enable row level security;
revoke all on public.reading_register_values from anon, authenticated;

comment on table public.reading_register_values is
  'One value per register of a meter reading. Append-only; written in the same transaction as the reading.';

create index reading_register_values_user_idx on public.reading_register_values (user_id);

-- -----------------------------------------------------------------------------
-- Append-only enforcement
-- -----------------------------------------------------------------------------
-- pg_trigger_depth() is 1 for a statement issued directly by a client and
-- greater than 1 when the row is deleted by a foreign-key cascade (the RI
-- trigger of the parent row runs first).
create or replace function public.prevent_reading_history_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'meter readings are append-only: add a correction instead of changing %', tg_table_name
      using errcode = '42501';
  end if;
  if pg_trigger_depth() <= 1 then
    raise exception 'meter readings are append-only: % rows are only removed with their connection or account', tg_table_name
      using errcode = '42501';
  end if;
  return old;
end;
$$;

create trigger meter_readings_append_only
  before update or delete on public.meter_readings
  for each row execute function public.prevent_reading_history_change();

create trigger reading_register_values_append_only
  before update or delete on public.reading_register_values
  for each row execute function public.prevent_reading_history_change();

-- -----------------------------------------------------------------------------
-- Insert checks for readings
-- -----------------------------------------------------------------------------
create or replace function public.check_meter_reading_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  meter record;
  local_day date;
begin
  -- Serialize readings per meter so the duplicate-time check cannot race.
  select m.installed_at, m.removed_at into meter
    from public.meters m where m.id = new.meter_id for update;

  if new.read_at > now() + interval '5 minutes' then
    raise exception 'a meter reading cannot be in the future' using errcode = '23514';
  end if;

  -- Dates are compared in Pakistan time.
  local_day := (new.read_at at time zone 'Asia/Karachi')::date;
  if meter.installed_at is not null and local_day < meter.installed_at then
    raise exception 'reading is before the meter was installed' using errcode = '23514';
  end if;
  if meter.removed_at is not null and local_day > meter.removed_at then
    raise exception 'reading is after the meter was removed' using errcode = '23514';
  end if;

  -- No two current (non-superseded) readings of a meter at the same instant.
  -- A correction may reuse the time of the reading it supersedes.
  if exists (
    select 1 from public.meter_readings r
    where r.meter_id = new.meter_id
      and r.read_at = new.read_at
      and r.id is distinct from new.supersedes_id
      and not exists (select 1 from public.meter_readings s where s.supersedes_id = r.id)
  ) then
    raise exception 'this meter already has a reading at %', new.read_at using errcode = '23505';
  end if;
  return new;
end;
$$;

create trigger meter_readings_check_insert
  before insert on public.meter_readings
  for each row execute function public.check_meter_reading_insert();

-- Register values may only be added in the transaction that created the
-- reading: created_at defaults to now() (the transaction start time) and
-- cannot be set by clients, so values can never be appended to old readings.
create or replace function public.check_reading_value_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.meter_readings r
    where r.id = new.reading_id and r.created_at = now()
  ) then
    raise exception 'register values can only be added together with their reading' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger reading_register_values_check_insert
  before insert on public.reading_register_values
  for each row execute function public.check_reading_value_insert();

-- At commit, every new reading must hold exactly the registers of its meter's
-- metering mode.
create or replace function public.ensure_reading_registers_match_meter()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  expected public.meter_register[];
  actual public.meter_register[];
begin
  if not exists (select 1 from public.meter_readings r where r.id = new.id) then
    return null; -- removed again in the same transaction
  end if;
  select case m.metering_mode
           when 'standard' then array['total']::public.meter_register[]
           else array['peak', 'off_peak']::public.meter_register[]
         end
    into expected
    from public.meters m where m.id = new.meter_id;
  select coalesce(array_agg(v.register order by v.register), '{}')
    into actual
    from public.reading_register_values v where v.reading_id = new.id;
  if actual is distinct from (select array_agg(e order by e) from unnest(expected) e) then
    raise exception 'reading % must have exactly the registers %', new.id, expected using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger meter_readings_require_register_values
  after insert on public.meter_readings
  deferrable initially deferred
  for each row execute function public.ensure_reading_registers_match_meter();

-- -----------------------------------------------------------------------------
-- Protect historical usage: once a meter has readings, its metering mode and
-- multiplier can only change through a recorded correction (migration 0011).
-- -----------------------------------------------------------------------------
create or replace function public.lock_meter_settings_with_readings()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.metering_mode is distinct from old.metering_mode or new.multiplier is distinct from old.multiplier)
     and pg_trigger_depth() <= 1
     and exists (select 1 from public.meter_readings r where r.meter_id = old.id) then
    raise exception 'metering mode and multiplier are locked once a meter has readings; record a meter setting correction instead'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger meters_lock_settings_with_readings
  before update on public.meters
  for each row execute function public.lock_meter_settings_with_readings();

-- -----------------------------------------------------------------------------
-- Privileges and policies
-- -----------------------------------------------------------------------------
grant select on public.meter_readings to authenticated;
grant insert (id, user_id, connection_id, meter_id, read_at, kind, source, status, supersedes_id, correction_reason, notes)
  on public.meter_readings to authenticated;
grant select on public.reading_register_values to authenticated;
grant insert (reading_id, user_id, register, value, rolled_over, dial_digits)
  on public.reading_register_values to authenticated;

create policy "meter_readings: owner can read"
  on public.meter_readings for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "meter_readings: owner can insert"
  on public.meter_readings for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy "reading_register_values: owner can read"
  on public.reading_register_values for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "reading_register_values: owner can insert"
  on public.reading_register_values for insert
  to authenticated
  with check (user_id = (select auth.uid()));
