-- =============================================================================
-- BijliWise · Migration 0015 · Tariff reference tables (structure only)
-- =============================================================================
-- Versioned, source-cited tariff data. THIS MIGRATION CONTAINS NO RATES.
-- Real rates are loaded later, only after the owner approves each row
-- (docs/tariff-review-2026.md), and never by editing a committed migration.
--
-- Rules enforced here:
--   * Shared reference data: signed-in users may READ; no client may write.
--     Writes happen only with the service role (an admin task).
--   * Only APPROVED rows are visible to users (RLS). A draft or withdrawn
--     version, adjustment or tax rule can therefore never reach an estimate
--     made with a user's credentials. The service checks the status too.
--   * Versioned: new rates never overwrite old ones. Once approved, a
--     version's dates, source and charges are frozen; it can only be
--     withdrawn. A correction is a new version.
--   * Approved versions of one provider and category may not overlap in time.
--   * Every row cites a source (title, URL, notification number and date,
--     date checked) and says whether its effective date is stated in the
--     source or derived.

create type public.tariff_review_status as enum ('draft', 'approved', 'withdrawn');
create type public.tariff_date_basis as enum ('stated', 'derived');
create type public.tariff_rate_class as enum ('lifeline', 'protected', 'unprotected', 'time_of_use');
-- whole_slab: every unit at the rate of the slab the total falls in.
-- telescopic: each block of units at its own slab's rate.
create type public.tariff_slab_method as enum ('whole_slab', 'telescopic');
create type public.tariff_fixed_charge_basis as enum (
  'none',                 -- no fixed charge on this row
  'per_connection_month', -- Rs per consumer per month
  'per_kw_sanctioned',    -- Rs per kW of sanctioned load per month
  'per_kw_billing_demand' -- Rs per kW of max(share x sanctioned load, MDI) per month
);
create type public.tariff_adjustment_kind as enum ('fuel_charges_adjustment', 'quarterly_adjustment');
create type public.tariff_adjustment_exemption as enum ('lifeline', 'prepaid', 'ev_charging', 'incremental_package');
-- estimate: an amount is calculated and shown as a separate line.
-- not_included: listed as "not included, unconfirmed" (never shown as zero).
-- note_only: a neutral note, no amount.
create type public.tax_rule_treatment as enum ('estimate', 'not_included', 'note_only');

-- --- Sources ------------------------------------------------------------------------
create table public.tariff_sources (
  id                  uuid primary key default gen_random_uuid(),
  title               text not null constraint tariff_sources_title_length check (char_length(btrim(title)) between 3 and 300),
  -- Official sources only: NEPRA, Government of Pakistan, DISCO or K-Electric.
  url                 text not null constraint tariff_sources_url_https check (url ~ '^https://[^\s]+$'),
  issuer              text not null constraint tariff_sources_issuer_length check (char_length(btrim(issuer)) between 2 and 120),
  notification_number text constraint tariff_sources_notification_length check (notification_number is null or char_length(notification_number) <= 80),
  notification_date   date,
  checked_on          date not null,
  created_at          timestamptz not null default now()
);

alter table public.tariff_sources enable row level security;
revoke all on public.tariff_sources from anon, authenticated;

comment on table public.tariff_sources is
  'Official documents tariff rows are taken from. Read-only for signed-in users.';

-- --- Versions -----------------------------------------------------------------------
create table public.tariff_versions (
  id                    uuid primary key default gen_random_uuid(),
  code                  text not null constraint tariff_versions_code_format check (code ~ '^[A-Z0-9][A-Z0-9_.-]{1,63}$'),
  provider_id           uuid not null references public.providers (id) on delete restrict,
  tariff_category_id    uuid not null references public.tariff_categories (id) on delete restrict,
  source_id             uuid not null references public.tariff_sources (id) on delete restrict,
  -- Half-open [effective_from, effective_to); null effective_to = open-ended.
  effective_from        date not null,
  effective_to          date,
  effective_from_basis  public.tariff_date_basis not null,
  -- Minimum monthly charge, only where no fixed charge applies (Rs). Null = unavailable.
  minimum_charge_single_phase numeric(12, 4) constraint tariff_versions_min_1p check (minimum_charge_single_phase is null or minimum_charge_single_phase >= 0),
  minimum_charge_three_phase  numeric(12, 4) constraint tariff_versions_min_3p check (minimum_charge_three_phase is null or minimum_charge_three_phase >= 0),
  status                public.tariff_review_status not null default 'draft',
  approved_at           timestamptz,
  approved_by           text constraint tariff_versions_approved_by_length check (approved_by is null or char_length(btrim(approved_by)) between 2 and 120),
  notes                 text constraint tariff_versions_notes_length check (notes is null or char_length(notes) <= 2000),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),

  constraint tariff_versions_code_provider_unique unique (provider_id, code),
  constraint tariff_versions_dates check (effective_to is null or effective_to > effective_from),
  constraint tariff_versions_approval_recorded
    check ((status = 'draft') = (approved_at is null) and (approved_at is null) = (approved_by is null)),
  -- Never two approved versions for the same provider and category on one day.
  constraint tariff_versions_no_overlapping_approved
    exclude using gist (
      provider_id with =,
      tariff_category_id with =,
      daterange(effective_from, effective_to, '[)') with &&
    ) where (status = 'approved')
);

alter table public.tariff_versions enable row level security;
revoke all on public.tariff_versions from anon, authenticated;

comment on table public.tariff_versions is
  'One notified tariff for one provider and category over a date range. Users see approved versions only.';
comment on column public.tariff_versions.effective_from_basis is
  'stated: the date is written in the source; derived: worked out from it (shown as a derived rule).';

create trigger tariff_versions_set_updated_at
  before update on public.tariff_versions
  for each row execute function public.set_updated_at();

-- --- Charges (slabs) ----------------------------------------------------------------------
create table public.tariff_charges (
  id                    uuid primary key default gen_random_uuid(),
  version_id            uuid not null references public.tariff_versions (id) on delete restrict,
  rate_class            public.tariff_rate_class not null,
  register              public.meter_register not null,
  slab_method           public.tariff_slab_method not null,
  -- Units in the month: from_units..to_units inclusive; null to_units = no upper limit.
  from_units            numeric(10, 2) not null constraint tariff_charges_from_non_negative check (from_units >= 0),
  to_units              numeric(10, 2),
  energy_rate           numeric(12, 4) not null constraint tariff_charges_energy_non_negative check (energy_rate >= 0), -- Rs per kWh
  fixed_charge          numeric(12, 4) constraint tariff_charges_fixed_non_negative check (fixed_charge is null or fixed_charge >= 0), -- Rs, see basis
  fixed_charge_basis    public.tariff_fixed_charge_basis not null default 'none',
  billing_demand_share  numeric(5, 4) constraint tariff_charges_share_range check (billing_demand_share is null or (billing_demand_share > 0 and billing_demand_share <= 1)),
  source_page           text constraint tariff_charges_source_page_length check (source_page is null or char_length(source_page) <= 60),
  created_at            timestamptz not null default now(),

  constraint tariff_charges_units_range check (to_units is null or to_units >= from_units),
  constraint tariff_charges_fixed_basis_consistent check (
    (fixed_charge_basis = 'none') = (fixed_charge is null)
    and (fixed_charge_basis = 'per_kw_billing_demand') = (billing_demand_share is not null)
  ),
  constraint tariff_charges_register_matches_class check (
    (rate_class = 'time_of_use') = (register in ('peak', 'off_peak'))
  )
  -- Slabs of one class and register may not overlap; checked when the version
  -- is approved (tariff_versions_check_before_approval), because btree_gist
  -- support for enum columns differs between PostgreSQL versions.
);

alter table public.tariff_charges enable row level security;
revoke all on public.tariff_charges from anon, authenticated;

comment on table public.tariff_charges is
  'Energy rate and fixed charge per slab of a tariff version. Visible only when the version is approved.';

create index tariff_charges_version_idx on public.tariff_charges (version_id);

-- --- Adjustments (FFCA / FCA, QTA) ------------------------------------------------------
create table public.tariff_adjustments (
  id                    uuid primary key default gen_random_uuid(),
  code                  text not null constraint tariff_adjustments_code_format check (code ~ '^[A-Z0-9][A-Z0-9_.-]{1,63}$'),
  kind                  public.tariff_adjustment_kind not null,
  source_id             uuid not null references public.tariff_sources (id) on delete restrict,
  rate                  numeric(12, 4) not null, -- Rs per kWh; may be negative
  -- Billing months, first day of month, inclusive.
  billing_month_from    date not null constraint tariff_adjustments_from_first check (extract(day from billing_month_from) = 1),
  billing_month_to      date not null constraint tariff_adjustments_to_first check (extract(day from billing_month_to) = 1),
  exemptions            public.tariff_adjustment_exemption[] not null default '{}',
  status                public.tariff_review_status not null default 'draft',
  approved_at           timestamptz,
  approved_by           text constraint tariff_adjustments_approved_by_length check (approved_by is null or char_length(btrim(approved_by)) between 2 and 120),
  notes                 text constraint tariff_adjustments_notes_length check (notes is null or char_length(notes) <= 2000),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),

  constraint tariff_adjustments_code_unique unique (code),
  constraint tariff_adjustments_months check (billing_month_to >= billing_month_from),
  constraint tariff_adjustments_approval_recorded
    check ((status = 'draft') = (approved_at is null) and (approved_at is null) = (approved_by is null))
);

alter table public.tariff_adjustments enable row level security;
revoke all on public.tariff_adjustments from anon, authenticated;

comment on table public.tariff_adjustments is
  'Per-kWh adjustments billed on top of the base tariff for given billing months. Users see approved rows only.';

create trigger tariff_adjustments_set_updated_at
  before update on public.tariff_adjustments
  for each row execute function public.set_updated_at();

create table public.tariff_adjustment_providers (
  adjustment_id         uuid not null references public.tariff_adjustments (id) on delete restrict,
  provider_id           uuid not null references public.providers (id) on delete restrict,
  primary key (adjustment_id, provider_id)
);

alter table public.tariff_adjustment_providers enable row level security;
revoke all on public.tariff_adjustment_providers from anon, authenticated;

comment on table public.tariff_adjustment_providers is
  'Providers an adjustment applies to (e.g. the FFCA applies to XWDISCOs and K-Electric).';

-- --- Taxes, duties and fees ---------------------------------------------------------------
create table public.tax_rules (
  id                    uuid primary key default gen_random_uuid(),
  code                  text not null constraint tax_rules_code_format check (code ~ '^[A-Z0-9][A-Z0-9_.-]{1,63}$'),
  name                  text not null constraint tax_rules_name_length check (char_length(btrim(name)) between 2 and 120),
  treatment             public.tax_rule_treatment not null,
  -- Percent of the charges shown, for treatment = 'estimate'.
  rate_percent          numeric(7, 4) constraint tax_rules_rate_range check (rate_percent is null or (rate_percent >= 0 and rate_percent <= 100)),
  -- For treatment = 'note_only': the bill amount (Rs) at or near which the note is shown
  -- (e.g. income tax s.235 applies from a bill amount). Null = always shown.
  note_threshold        numeric(14, 2) constraint tax_rules_threshold_non_negative check (note_threshold is null or note_threshold >= 0),
  source_id             uuid references public.tariff_sources (id) on delete restrict,
  effective_from        date not null,
  effective_to          date,
  status                public.tariff_review_status not null default 'draft',
  approved_at           timestamptz,
  approved_by           text constraint tax_rules_approved_by_length check (approved_by is null or char_length(btrim(approved_by)) between 2 and 120),
  notes                 text constraint tax_rules_notes_length check (notes is null or char_length(notes) <= 2000),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),

  constraint tax_rules_code_from_unique unique (code, effective_from),
  constraint tax_rules_dates check (effective_to is null or effective_to > effective_from),
  constraint tax_rules_estimate_needs_rate_and_source
    check (treatment <> 'estimate' or (rate_percent is not null and source_id is not null)),
  constraint tax_rules_approval_recorded
    check ((status = 'draft') = (approved_at is null) and (approved_at is null) = (approved_by is null))
);

alter table public.tax_rules enable row level security;
revoke all on public.tax_rules from anon, authenticated;

comment on table public.tax_rules is
  'How each tax, duty or fee appears with an estimate: calculated, listed as not included, or a note. Users see approved rows only.';

create trigger tax_rules_set_updated_at
  before update on public.tax_rules
  for each row execute function public.set_updated_at();

-- Providers a rule does NOT apply to (e.g. no sales tax line for TESCO until
-- its exemption is confirmed either way).
create table public.tax_rule_provider_exclusions (
  tax_rule_id           uuid not null references public.tax_rules (id) on delete restrict,
  provider_id           uuid not null references public.providers (id) on delete restrict,
  reason                text not null constraint tax_rule_exclusions_reason_length check (char_length(btrim(reason)) between 3 and 300),
  primary key (tax_rule_id, provider_id)
);

alter table public.tax_rule_provider_exclusions enable row level security;
revoke all on public.tax_rule_provider_exclusions from anon, authenticated;

-- --- Approved rows are frozen --------------------------------------------------------------
-- An approved row may only be withdrawn (status, and updated_at by the
-- trigger). Everything else, including deleting it, is refused. Rows that
-- belong to an approved parent (charges, provider links, exclusions) cannot
-- be added, changed or removed.
create or replace function public.tariff_freeze_approved()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  old_row jsonb := to_jsonb(old);
  new_row jsonb;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception '% %: an approved or withdrawn row cannot be deleted', tg_table_name, old.id using errcode = '42501';
    end if;
    return old;
  end if;
  new_row := to_jsonb(new);
  if old.status = 'withdrawn' then
    raise exception '% %: a withdrawn row cannot be changed', tg_table_name, old.id using errcode = '42501';
  end if;
  if old.status = 'approved' then
    if new.status = 'draft' then
      raise exception '% %: an approved row cannot go back to draft; withdraw it and add a new one', tg_table_name, old.id using errcode = '42501';
    end if;
    if (old_row - 'status' - 'updated_at') is distinct from (new_row - 'status' - 'updated_at') then
      raise exception '% %: approved rows are frozen; add a new version instead', tg_table_name, old.id using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger tariff_versions_freeze_approved
  before update or delete on public.tariff_versions
  for each row execute function public.tariff_freeze_approved();
create trigger tariff_adjustments_freeze_approved
  before update or delete on public.tariff_adjustments
  for each row execute function public.tariff_freeze_approved();
create trigger tax_rules_freeze_approved
  before update or delete on public.tax_rules
  for each row execute function public.tariff_freeze_approved();

create or replace function public.tariff_parent_status(p_table text, p_row jsonb)
returns public.tariff_review_status
language sql
stable
set search_path = ''
as $$
  select case p_table
    when 'tariff_charges' then (select status from public.tariff_versions where id = (p_row->>'version_id')::uuid)
    when 'tariff_adjustment_providers' then (select status from public.tariff_adjustments where id = (p_row->>'adjustment_id')::uuid)
    when 'tax_rule_provider_exclusions' then (select status from public.tax_rules where id = (p_row->>'tax_rule_id')::uuid)
  end;
$$;

create or replace function public.tariff_freeze_children()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- The parent of the old row (update, delete) and of the new row (insert, update) must be a draft.
  if tg_op in ('UPDATE', 'DELETE')
     and public.tariff_parent_status(tg_table_name, to_jsonb(old)) is distinct from 'draft' then
    raise exception '%: rows of an approved or withdrawn parent are frozen', tg_table_name using errcode = '42501';
  end if;
  if tg_op in ('INSERT', 'UPDATE')
     and public.tariff_parent_status(tg_table_name, to_jsonb(new)) is distinct from 'draft' then
    raise exception '%: rows of an approved or withdrawn parent are frozen', tg_table_name using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger tariff_charges_freeze
  before insert or update or delete on public.tariff_charges
  for each row execute function public.tariff_freeze_children();
create trigger tariff_adjustment_providers_freeze
  before insert or update or delete on public.tariff_adjustment_providers
  for each row execute function public.tariff_freeze_children();
create trigger tax_rule_provider_exclusions_freeze
  before insert or update or delete on public.tax_rule_provider_exclusions
  for each row execute function public.tariff_freeze_children();

-- A version can be approved only with charges whose slabs do not overlap.
create or replace function public.tariff_versions_check_before_approval()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'approved' and old.status = 'draft' then
    if not exists (select 1 from public.tariff_charges c where c.version_id = new.id) then
      raise exception 'tariff version % has no charges and cannot be approved', new.id using errcode = '23514';
    end if;
    if exists (
      select 1
        from public.tariff_charges a
        join public.tariff_charges b
          on b.version_id = a.version_id and b.rate_class = a.rate_class and b.register = a.register and b.id <> a.id
       where a.version_id = new.id
         and numrange(a.from_units, a.to_units, '[]') && numrange(b.from_units, b.to_units, '[]')
    ) then
      raise exception 'tariff version % has overlapping slabs and cannot be approved', new.id using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger tariff_versions_check_before_approval
  before update of status on public.tariff_versions
  for each row execute function public.tariff_versions_check_before_approval();

-- --- Read access: signed-in users, approved rows only ----------------------------------------
grant select on public.tariff_sources, public.tariff_versions, public.tariff_charges,
  public.tariff_adjustments, public.tariff_adjustment_providers,
  public.tax_rules, public.tax_rule_provider_exclusions to authenticated;

create policy "tariff_sources: signed-in users can read"
  on public.tariff_sources for select to authenticated using (true);

create policy "tariff_versions: signed-in users read approved"
  on public.tariff_versions for select to authenticated using (status = 'approved');

create policy "tariff_charges: signed-in users read charges of approved versions"
  on public.tariff_charges for select to authenticated
  using (exists (select 1 from public.tariff_versions v where v.id = version_id and v.status = 'approved'));

create policy "tariff_adjustments: signed-in users read approved"
  on public.tariff_adjustments for select to authenticated using (status = 'approved');

create policy "tariff_adjustment_providers: signed-in users read approved"
  on public.tariff_adjustment_providers for select to authenticated
  using (exists (select 1 from public.tariff_adjustments a where a.id = adjustment_id and a.status = 'approved'));

create policy "tax_rules: signed-in users read approved"
  on public.tax_rules for select to authenticated using (status = 'approved');

create policy "tax_rule_provider_exclusions: signed-in users read approved"
  on public.tax_rule_provider_exclusions for select to authenticated
  using (exists (select 1 from public.tax_rules t where t.id = tax_rule_id and t.status = 'approved'));
