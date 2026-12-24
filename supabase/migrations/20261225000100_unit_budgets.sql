-- =============================================================================
-- BijliWise · Migration 0017 · Unit budgets (Phase 3)
-- =============================================================================
-- A budget is a number of UNITS (kWh) per billing cycle for one connection.
-- It belongs to one user. Rupee budgets are deliberately not supported: the
-- estimate leaves out charges that are not confirmed (duty, PTV fee, DSS,
-- further tax), so a rupee figure would mislead.
--
-- At most one ACTIVE budget per connection. Changing the number updates the
-- active budget; removing it ends it (status 'ended', kept as history). An
-- ended budget is frozen.

create table public.unit_budgets (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  connection_id  uuid not null,
  units          numeric(10, 2) not null
                 constraint unit_budgets_units_range check (units > 0 and units <= 100000),
  status         text not null default 'active'
                 constraint unit_budgets_status check (status in ('active', 'ended')),
  ended_at       timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  -- The connection must belong to the same user (FK on the owner pair).
  constraint unit_budgets_connection_owner_fk
    foreign key (connection_id, user_id)
    references public.electricity_connections (id, user_id)
    on delete cascade,
  constraint unit_budgets_ended_at check ((status = 'ended') = (ended_at is not null))
);

-- RLS on and default access removed in the same file that creates the table.
alter table public.unit_budgets enable row level security;
revoke all on public.unit_budgets from anon, authenticated;

comment on table public.unit_budgets is
  'Unit (kWh) budget per billing cycle for one connection. One active budget per connection. Owner-only via RLS. No rupee amounts.';

create unique index unit_budgets_one_active_per_connection on public.unit_budgets (connection_id) where status = 'active';
create index unit_budgets_user_idx on public.unit_budgets (user_id);

create trigger unit_budgets_set_updated_at
  before update on public.unit_budgets
  for each row execute function public.set_updated_at();

-- An ended budget is history: it cannot be changed or re-opened.
create or replace function public.unit_budgets_freeze_ended()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'ended' then
    raise exception 'an ended budget cannot be changed' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger unit_budgets_freeze_ended
  before update on public.unit_budgets
  for each row execute function public.unit_budgets_freeze_ended();

grant select on public.unit_budgets to authenticated;
grant insert (user_id, connection_id, units) on public.unit_budgets to authenticated;
grant update (units, status, ended_at) on public.unit_budgets to authenticated;

create policy "unit_budgets: owner can read" on public.unit_budgets for select to authenticated
  using (user_id = (select auth.uid()));
create policy "unit_budgets: owner can insert" on public.unit_budgets for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "unit_budgets: owner can update" on public.unit_budgets for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
