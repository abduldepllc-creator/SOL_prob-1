-- =============================================================================
-- BijliWise · Migration 0018 · Tariff replacement, unconfirmed exemptions,
--                              saved next reading dates (Phase 3, round 5)
-- =============================================================================
-- Structure only. No rates (those are in 0019).
--
-- 1. tariff_adjustments.unconfirmed_exemptions: groups for which no official
--    source settles whether an adjustment applies (e.g. lifeline and the FFCA
--    in January 2027). The app lists the adjustment as "not included,
--    unconfirmed" for them: never charged, never shown as zero.
--
-- 2. tariff_versions.replaces_version_id / replaces_version_code: a tariff
--    notified late but applying from an earlier date (e.g. notified mid-January,
--    applies from 1 January) REPLACES the version in force on those days.
--    Approved rows stay frozen, so the replacement is, in one transaction:
--      a. insert the new version(s) as draft, with replaces_version_id set
--         (and, if needed, a shortened copy of the old version, also replacing it);
--      b. withdraw the old version (approved -> withdrawn is the only change
--         an approved row allows);
--      c. approve the new version(s). Approval is refused unless the replaced
--         version is already withdrawn.
--    The code is kept on the new row because users cannot read withdrawn rows;
--    the app shows a short "replaced ... recalculated" note.
--
-- 3. next_reading_dates: the next reading date the user confirmed for the
--    current billing cycle of one connection (one row per connection), so the
--    dashboard can show the forecast. It belongs to one user. It is cleared
--    when a bill with a later reading date starts a new cycle.

-- --- 1. Unconfirmed exemptions ---------------------------------------------------------
alter table public.tariff_adjustments
  add column unconfirmed_exemptions public.tariff_adjustment_exemption[] not null default '{}';

alter table public.tariff_adjustments
  add constraint tariff_adjustments_exemptions_disjoint
  check (not (exemptions && unconfirmed_exemptions));

comment on column public.tariff_adjustments.unconfirmed_exemptions is
  'Groups for which no official source settles whether the adjustment applies. Listed as not included, unconfirmed.';

-- --- 2. Replacement of an approved version -------------------------------------------------
alter table public.tariff_versions
  add column replaces_version_id uuid references public.tariff_versions (id) on delete restrict,
  add column replaces_version_code text
    constraint tariff_versions_replaces_code_format check (replaces_version_code is null or replaces_version_code ~ '^[A-Z0-9][A-Z0-9_.-]{1,63}$');

alter table public.tariff_versions
  add constraint tariff_versions_replaces_pair
    check ((replaces_version_id is null) = (replaces_version_code is null)),
  add constraint tariff_versions_replaces_not_self
    check (replaces_version_id is null or replaces_version_id <> id);

comment on column public.tariff_versions.replaces_version_id is
  'The withdrawn version this one replaced (e.g. a backdated tariff). Users cannot read withdrawn rows, so the code is kept too.';

-- The replaced version must be the same provider and category, its code must
-- match, and it must already be withdrawn when the new version is approved.
create or replace function public.tariff_versions_check_replacement()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  old_version public.tariff_versions;
begin
  if new.replaces_version_id is null then
    return new;
  end if;
  select * into old_version from public.tariff_versions where id = new.replaces_version_id;
  if old_version.provider_id <> new.provider_id or old_version.tariff_category_id <> new.tariff_category_id then
    raise exception 'tariff version % can only replace a version of the same provider and category', new.id using errcode = '23514';
  end if;
  if old_version.code <> new.replaces_version_code then
    raise exception 'tariff version %: replaces_version_code must be the replaced version''s code', new.id using errcode = '23514';
  end if;
  if new.status = 'approved' and old_version.status <> 'withdrawn' then
    raise exception 'tariff version % cannot be approved until the version it replaces is withdrawn', new.id using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger tariff_versions_check_replacement
  before insert or update on public.tariff_versions
  for each row execute function public.tariff_versions_check_replacement();

-- --- 3. Saved next reading dates -------------------------------------------------------------
create table public.next_reading_dates (
  connection_id      uuid primary key,
  user_id            uuid not null,
  -- The cycle this date belongs to: the cycle's start date (the last bill's reading date, or the start the user entered).
  cycle_start        date not null,
  next_reading_date  date not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  constraint next_reading_dates_connection_owner_fk
    foreign key (connection_id, user_id)
    references public.electricity_connections (id, user_id)
    on delete cascade,
  -- Same limit as the app: within 62 days (two billing months) of the cycle start.
  constraint next_reading_dates_range
    check (next_reading_date > cycle_start and next_reading_date <= cycle_start + 62)
);

-- RLS on and default access removed in the same file that creates the table.
alter table public.next_reading_dates enable row level security;
revoke all on public.next_reading_dates from anon, authenticated;

comment on table public.next_reading_dates is
  'Next reading date the user confirmed for the current billing cycle of one connection. Owner-only via RLS. Cleared when a later bill starts a new cycle.';

create index next_reading_dates_user_idx on public.next_reading_dates (user_id);

create trigger next_reading_dates_set_updated_at
  before update on public.next_reading_dates
  for each row execute function public.set_updated_at();

grant select, delete on public.next_reading_dates to authenticated;
grant insert (connection_id, user_id, cycle_start, next_reading_date) on public.next_reading_dates to authenticated;
grant update (cycle_start, next_reading_date) on public.next_reading_dates to authenticated;

create policy "next_reading_dates: owner can read" on public.next_reading_dates for select to authenticated
  using (user_id = (select auth.uid()));
create policy "next_reading_dates: owner can insert" on public.next_reading_dates for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "next_reading_dates: owner can update" on public.next_reading_dates for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "next_reading_dates: owner can delete" on public.next_reading_dates for delete to authenticated
  using (user_id = (select auth.uid()));

-- A bill with a reading date after the saved cycle's start begins a new cycle:
-- the saved date belonged to the old cycle, so it is removed. Runs with the
-- caller's rights (SECURITY INVOKER): the bill and the saved date have the same owner.
create or replace function public.next_reading_dates_clear_on_new_bill()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.reading_date is not null then
    delete from public.next_reading_dates
     where connection_id = new.connection_id
       and cycle_start < new.reading_date;
  end if;
  return new;
end;
$$;

create trigger bills_clear_next_reading_date
  after insert or update of reading_date on public.bills
  for each row execute function public.next_reading_dates_clear_on_new_bill();
