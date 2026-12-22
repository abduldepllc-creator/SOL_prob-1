-- =============================================================================
-- BijliWise · Migration 0005 · Row Level Security and privileges
-- =============================================================================
-- Every table is RLS-protected. RLS is enabled, and Supabase's default grants
-- revoked, in the migration that creates each table; this migration grants
-- the minimum privileges back and adds the policies. User-owned rows are
-- visible and writable only by their owner (auth.uid()). Reference tables are
-- read-only for clients.
-- `(select auth.uid())` is used so PostgreSQL evaluates it once per statement.
--
-- The service_role (server-only, never exposed to browsers) bypasses RLS and
-- is reserved for administrative tasks such as account deletion.

-- -----------------------------------------------------------------------------
-- Table privileges: grant the minimum (everything was revoked at creation).
-- -----------------------------------------------------------------------------
grant select on public.providers         to anon, authenticated;
grant select on public.tariff_categories to anon, authenticated;
grant select on public.profiles          to authenticated;
-- Only user-editable columns. id, created_at and updated_at (set by trigger)
-- can never be written by clients.
grant update (full_name, phone) on public.profiles to authenticated;
-- Direct connection writes stay granted in Phase 1; routing them through the
-- server / an RPC is scheduled for Phase 5 (docs/known-issues.md).
grant select, insert, update, delete on public.electricity_connections to authenticated;

-- -----------------------------------------------------------------------------
-- profiles: owner may read and update; rows are created by the signup trigger
-- and deleted by the auth.users cascade.
-- -----------------------------------------------------------------------------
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
create policy "providers: anyone can read"
  on public.providers for select
  to anon, authenticated
  using (true);

create policy "tariff_categories: anyone can read"
  on public.tariff_categories for select
  to anon, authenticated
  using (true);

-- -----------------------------------------------------------------------------
-- electricity_connections: full CRUD on the caller's own rows only.
-- -----------------------------------------------------------------------------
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
