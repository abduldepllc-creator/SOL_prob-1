-- =============================================================================
-- BijliWise · Migration 0002 · User profiles
-- =============================================================================
-- One profile per Supabase Auth user (profiles.id = auth.users.id).
-- Deleting the auth user deletes the profile and, through cascades, every
-- record the user owns (account deletion requirement).

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null default ''
              constraint profiles_full_name_length check (char_length(full_name) <= 80),
  phone       text
              constraint profiles_phone_format check (phone is null or phone ~ '^\+?[0-9][0-9 -]{6,18}$'),
  locale      text not null default 'en'
              constraint profiles_locale_supported check (locale in ('en', 'ur')),
  timezone    text not null default 'Asia/Karachi',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Lock the table down immediately, in the same migration that creates it.
-- Supabase's default privileges grant ALL on new public tables to anon and
-- authenticated; without this, the table would be readable and writable
-- through the API until a later migration ran. Grants and policies are added
-- deliberately in 20261223000500_row_level_security.sql.
alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;

comment on table public.profiles is
  'Per-user profile. Owned by the matching auth.users row; protected by RLS.';
comment on column public.profiles.locale is
  'UI language preference. "ur" is reserved for future Urdu/RTL support.';
comment on column public.profiles.timezone is
  'IANA time zone used for billing-day boundaries.';

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Create a profile automatically when a user signs up.
-- SECURITY DEFINER because the auth schema inserts on behalf of a new user;
-- search_path is pinned to prevent hijacking.
-- -----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 80)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
