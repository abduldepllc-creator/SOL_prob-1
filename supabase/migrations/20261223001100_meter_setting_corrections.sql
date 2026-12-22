-- =============================================================================
-- BijliWise · Migration 0011 · Meter setting corrections and meter replacement
-- =============================================================================
-- Once a meter has readings, its metering mode and multiplier are locked
-- (trigger meters_lock_settings_with_readings, migration 0007), because
-- changing them silently rewrites past usage.
--
-- 1. If a value was ENTERED WRONGLY, the user records a correction here. The
--    row keeps the old value, the new value, the reason and the date; a
--    trigger applies it to the meter (the only path allowed through the lock).
--    Corrections are append-only.
-- 2. If the PHYSICAL METER CHANGED, replace_meter() closes the old meter with
--    a final reading and starts the new one with an opening reading, all in
--    one transaction.

create table public.meter_setting_corrections (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  connection_id  uuid not null,
  meter_id       uuid not null,
  setting        text not null constraint meter_setting_corrections_setting check (setting in ('metering_mode', 'multiplier')),
  -- Filled in by the trigger from the meter itself; clients cannot set it.
  old_value      text not null default '',
  new_value      text not null,
  reason         text not null
                 constraint meter_setting_corrections_reason_length check (char_length(btrim(reason)) between 3 and 300),
  created_at     timestamptz not null default now(),

  constraint meter_setting_corrections_connection_owner_fk
    foreign key (connection_id, user_id)
    references public.electricity_connections (id, user_id)
    on delete cascade,
  constraint meter_setting_corrections_meter_fk
    foreign key (meter_id, connection_id)
    references public.meters (id, connection_id)
    on delete cascade,
  constraint meter_setting_corrections_value_format check (
    (setting = 'metering_mode' and new_value in ('standard', 'time_of_use'))
    or (setting = 'multiplier' and new_value ~ '^\d{1,6}(\.\d{1,4})?$' and new_value::numeric > 0)
  )
);

alter table public.meter_setting_corrections enable row level security;
revoke all on public.meter_setting_corrections from anon, authenticated;

comment on table public.meter_setting_corrections is
  'Audit trail of corrections to a meter''s metering mode or multiplier after readings exist. Append-only. Protected by RLS.';

create index meter_setting_corrections_meter_idx on public.meter_setting_corrections (meter_id, created_at);
create index meter_setting_corrections_user_idx on public.meter_setting_corrections (user_id);

create or replace function public.prepare_meter_setting_correction()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  meter record;
begin
  select m.metering_mode::text as metering_mode, m.multiplier::text as multiplier
    into meter
    from public.meters m where m.id = new.meter_id and m.connection_id = new.connection_id for update;
  if not found then
    raise exception 'meter not found for this connection' using errcode = '23503';
  end if;
  new.old_value := case new.setting when 'metering_mode' then meter.metering_mode else meter.multiplier end;
  if (new.setting = 'metering_mode' and new.new_value = new.old_value)
     or (new.setting = 'multiplier' and new.new_value::numeric = new.old_value::numeric) then
    raise exception 'the corrected value is the same as the current value' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger meter_setting_corrections_prepare
  before insert on public.meter_setting_corrections
  for each row execute function public.prepare_meter_setting_correction();

-- Applies the correction. The UPDATE runs one trigger level deep, which the
-- lock trigger allows; a client's direct UPDATE of meters does not.
create or replace function public.apply_meter_setting_correction()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.setting = 'metering_mode' then
    update public.meters set metering_mode = new.new_value::public.metering_mode where id = new.meter_id;
  else
    update public.meters set multiplier = new.new_value::numeric where id = new.meter_id;
  end if;
  return null;
end;
$$;

create trigger meter_setting_corrections_apply
  after insert on public.meter_setting_corrections
  for each row execute function public.apply_meter_setting_correction();

create trigger meter_setting_corrections_append_only
  before update or delete on public.meter_setting_corrections
  for each row execute function public.prevent_reading_history_change();

grant select on public.meter_setting_corrections to authenticated;
grant insert (user_id, connection_id, meter_id, setting, new_value, reason)
  on public.meter_setting_corrections to authenticated;

create policy "meter_setting_corrections: owner can read" on public.meter_setting_corrections for select to authenticated
  using (user_id = (select auth.uid()));
create policy "meter_setting_corrections: owner can insert" on public.meter_setting_corrections for insert to authenticated
  with check (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Atomic meter replacement (SECURITY INVOKER: runs with the caller's RLS).
-- values: [{"register": "total", "value": "123.45", "rolled_over": false, "dial_digits": null}, ...]
-- -----------------------------------------------------------------------------
create or replace function public.replace_meter(
  p_connection_id    uuid,
  p_old_meter_id     uuid,
  p_closing_read_at  timestamptz,
  p_closing_values   jsonb,
  p_replaced_on      date,
  p_serial_number    text,
  p_metering_mode    public.metering_mode,
  p_multiplier       numeric,
  p_opening_read_at  timestamptz,
  p_opening_values   jsonb,
  p_notes            text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  closing_id uuid;
  opening_id uuid;
  new_meter_id uuid;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  insert into public.meter_readings (user_id, connection_id, meter_id, read_at, kind, source, status, notes)
    values (uid, p_connection_id, p_old_meter_id, p_closing_read_at, 'closing', 'meter_replacement', 'confirmed', p_notes)
    returning id into closing_id;
  insert into public.reading_register_values (reading_id, user_id, register, value, rolled_over, dial_digits)
    select closing_id, uid, (v ->> 'register')::public.meter_register, (v ->> 'value')::numeric,
           coalesce((v ->> 'rolled_over')::boolean, false), (v ->> 'dial_digits')::smallint
      from jsonb_array_elements(p_closing_values) v;

  update public.meters set removed_at = p_replaced_on
    where id = p_old_meter_id and connection_id = p_connection_id and removed_at is null;
  if not found then
    raise exception 'the meter to replace is not the active meter of this connection' using errcode = '23514';
  end if;

  insert into public.meters (connection_id, user_id, serial_number, metering_mode, multiplier, installed_at)
    values (p_connection_id, uid, p_serial_number, p_metering_mode, p_multiplier, p_replaced_on)
    returning id into new_meter_id;

  insert into public.meter_readings (user_id, connection_id, meter_id, read_at, kind, source, status)
    values (uid, p_connection_id, new_meter_id, p_opening_read_at, 'opening', 'meter_replacement', 'confirmed')
    returning id into opening_id;
  insert into public.reading_register_values (reading_id, user_id, register, value, rolled_over, dial_digits)
    select opening_id, uid, (v ->> 'register')::public.meter_register, (v ->> 'value')::numeric, false, null
      from jsonb_array_elements(p_opening_values) v;

  return new_meter_id;
end;
$$;

revoke all on function public.replace_meter(uuid, uuid, timestamptz, jsonb, date, text, public.metering_mode, numeric, timestamptz, jsonb, text)
  from public, anon;
grant execute on function public.replace_meter(uuid, uuid, timestamptz, jsonb, date, text, public.metering_mode, numeric, timestamptz, jsonb, text)
  to authenticated;
