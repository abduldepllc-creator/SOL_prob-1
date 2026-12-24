-- =============================================================================
-- BijliWise · Migration 0016 · Uncertain start dates, peak periods, no synthetic data
-- =============================================================================
-- Structure only. THIS MIGRATION CONTAINS NO RATES AND NO PEAK HOURS.
--
-- 1. tariff_versions.effective_from_uncertain_until
--    Some versions have no stated start date (S.R.O. 279(I)/2026: "notify
--    immediately"). Approved versions still may not overlap, so such a version
--    is stored from the earliest date it can have started, and this column
--    marks the window [effective_from, effective_from_uncertain_until) in which
--    the true start lies. For any period touching that window the app also
--    shows the version that ended on effective_from, side by side, never blended.
--
-- 2. tariff_peak_periods
--    Peak hours of a time-of-use version, for DISPLAY ONLY (no advice), each
--    row citing its own source (K-Electric's hours come from KE's published
--    schedule, not from the notification). Same rules as tariff_charges:
--    readable only when the version is approved, frozen with it.
--
-- 3. tariff_sources may not hold synthetic test data: the app's synthetic
--    rates use the reserved ".invalid" domain and the word SYNTHETIC, and both
--    are refused here so they can never be loaded into a real database.

-- --- 1. Uncertain start window ---------------------------------------------------------
alter table public.tariff_versions
  add column effective_from_uncertain_until date,
  add constraint tariff_versions_uncertain_window check (
    effective_from_uncertain_until is null
    or (
      effective_from_uncertain_until > effective_from
      and (effective_to is null or effective_from_uncertain_until <= effective_to)
      and effective_from_basis = 'derived'
    )
  );

comment on column public.tariff_versions.effective_from_uncertain_until is
  'Set when the start date is not stated: the version started on some day in [effective_from, this date). '
  'Periods touching the window are also estimated under the preceding version, shown separately.';

-- --- 2. Peak periods ---------------------------------------------------------------------
create table public.tariff_peak_periods (
  id                    uuid primary key default gen_random_uuid(),
  version_id            uuid not null references public.tariff_versions (id) on delete restrict,
  source_id             uuid not null references public.tariff_sources (id) on delete restrict,
  -- Calendar months, inclusive; may wrap the year end (12 to 2 = December to February).
  month_from            smallint not null constraint tariff_peak_periods_month_from check (month_from between 1 and 12),
  month_to              smallint not null constraint tariff_peak_periods_month_to check (month_to between 1 and 12),
  -- Local time (Asia/Karachi), [starts_at, ends_at). Peak periods do not cross midnight.
  starts_at             time not null,
  ends_at               time not null,
  source_page           text constraint tariff_peak_periods_source_page_length check (source_page is null or char_length(source_page) <= 60),
  notes                 text constraint tariff_peak_periods_notes_length check (notes is null or char_length(notes) <= 500),
  created_at            timestamptz not null default now(),

  constraint tariff_peak_periods_times check (ends_at > starts_at)
);

alter table public.tariff_peak_periods enable row level security;
revoke all on public.tariff_peak_periods from anon, authenticated;

comment on table public.tariff_peak_periods is
  'Peak hours of a time-of-use tariff version, for display only. Visible only when the version is approved.';

create index tariff_peak_periods_version_idx on public.tariff_peak_periods (version_id);

create or replace function public.tariff_parent_status(p_table text, p_row jsonb)
returns public.tariff_review_status
language sql
stable
set search_path = ''
as $$
  select case p_table
    when 'tariff_charges' then (select status from public.tariff_versions where id = (p_row->>'version_id')::uuid)
    when 'tariff_peak_periods' then (select status from public.tariff_versions where id = (p_row->>'version_id')::uuid)
    when 'tariff_adjustment_providers' then (select status from public.tariff_adjustments where id = (p_row->>'adjustment_id')::uuid)
    when 'tax_rule_provider_exclusions' then (select status from public.tax_rules where id = (p_row->>'tax_rule_id')::uuid)
  end;
$$;

create trigger tariff_peak_periods_freeze
  before insert or update or delete on public.tariff_peak_periods
  for each row execute function public.tariff_freeze_children();

grant select on public.tariff_peak_periods to authenticated;

create policy "tariff_peak_periods: signed-in users read periods of approved versions"
  on public.tariff_peak_periods for select to authenticated
  using (exists (select 1 from public.tariff_versions v where v.id = version_id and v.status = 'approved'));

-- --- 3. No synthetic sources -------------------------------------------------------------
alter table public.tariff_sources
  add constraint tariff_sources_not_synthetic check (
    url !~* '^https://([^/]*\.)?invalid(/|$)'
    and title !~* 'synthetic'
  );
