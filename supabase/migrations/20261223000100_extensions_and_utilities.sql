-- =============================================================================
-- BijliWise · Migration 0001 · Extensions and shared utilities
-- =============================================================================
-- Creates the extensions and helper functions every later migration relies on.
-- Never edit this file after it has been applied; add a new migration instead.

-- pgcrypto: gen_random_uuid() (also built into PostgreSQL 13+) and digest helpers.
create extension if not exists pgcrypto with schema extensions;

-- btree_gist: required later for exclusion constraints that prevent
-- overlapping tariff effective-date ranges (tariff_versions, Phase 3).
create extension if not exists btree_gist with schema extensions;

-- -----------------------------------------------------------------------------
-- set_updated_at(): keeps updated_at current on every UPDATE.
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

comment on function public.set_updated_at() is
  'Trigger function: stamps updated_at with now() on UPDATE.';
