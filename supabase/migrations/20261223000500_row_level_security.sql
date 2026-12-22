-- =============================================================================
-- BijliWise · Migration 0005 · Row Level Security and privileges
-- =============================================================================
-- Every table is RLS-protected. User-owned rows are visible and writable only
-- by their owner (auth.uid()). Reference tables are read-only for clients.
-- `(select auth.uid())` is used so PostgreSQL evaluates it once per statement.
--
-- The service_role (server-only, never exposed to browsers) bypasses RLS and
-- is reserved for administrative tasks such as account deletion.

-- -----------------------------------------------------------------------------
-- Table privileges: start from nothing, then grant the minimum.
-- -----------------------------------------------------------------------------
revoke all on public.profiles                from anon, authenticated;
revoke all on public.providers               from anon, authenticated;
revoke all on public.tariff_categories       from anon, authenticated;
revoke all on public.electricity_connections from anon, authenticated;

grant select on public.providers         to anon, authenticated;
grant select on public.tariff_categories to anon, authenticated;
grant select, update on public.profiles  to authenticated;
grant select, insert, update, delete on public.electricity_connections to authenticated;

-- -----------------------------------------------------------------------------
-- profiles: owner may read and update; rows are created by the signup trigger
-- and deleted by the auth.users cascade.
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;

create policy "profiles: owner can read"
  on public.profiles for select
  to authenticated
  using (id = (select auth.uid()));

create policy "profiles: owner can update"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Reference data: readable by everyone, writable by nobody (except migrations).
-- -----------------------------------------------------------------------------
alter table public.providers enable row level security;

create policy "providers: anyone can read"
  on public.providers for select
  to anon, authenticated
  using (true);

alter table public.tariff_categories enable row level security;

create policy "tariff_categories: anyone can read"
  on public.tariff_categories for select
  to anon, authenticated
  using (true);

-- -----------------------------------------------------------------------------
-- electricity_connections: full CRUD on the caller's own rows only.
-- -----------------------------------------------------------------------------
alter table public.electricity_connections enable row level security;

create policy "electricity_connections: owner can read"
  on public.electricity_connections for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "electricity_connections: owner can insert"
  on public.electricity_connections for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy "electricity_connections: owner can update"
  on public.electricity_connections for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "electricity_connections: owner can delete"
  on public.electricity_connections for delete
  to authenticated
  using (user_id = (select auth.uid()));
