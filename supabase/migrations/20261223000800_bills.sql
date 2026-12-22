-- =============================================================================
-- BijliWise · Migration 0008 · Bills
-- =============================================================================
-- Electricity bills, entered manually or confirmed by the user after reading
-- a bill document. Money is integer paisa (bigint); readings and units are
-- exact numerics. Readings printed on a bill are OFFICIAL bill readings and
-- live in bill_register_readings, separate from the user's meter_readings.
--
-- No column holds raw OCR text. field_sources records only whether each value
-- was extracted, corrected or entered manually.

create type public.bill_line_item_type as enum (
  'energy', 'fixed_charges', 'fpa', 'quarterly_adjustment', 'taxes', 'arrears', 'credit', 'other'
);

create table public.bills (
  id                           uuid primary key default gen_random_uuid(),
  user_id                      uuid not null,
  connection_id                uuid not null,
  -- First day of the billing month.
  billing_month                date not null
                               constraint bills_billing_month_first_day check (extract(day from billing_month) = 1),
  issue_date                   date,
  reading_date                 date,
  due_date                     date,
  units_billed                 numeric(12, 2)
                               constraint bills_units_non_negative check (units_billed is null or units_billed >= 0),
  amount_payable_paisa         bigint not null
                               constraint bills_amount_payable_range check (abs(amount_payable_paisa) < 100000000000),
  amount_after_due_date_paisa  bigint
                               constraint bills_amount_after_due_range
                               check (amount_after_due_date_paisa is null or abs(amount_after_due_date_paisa) < 100000000000),
  tariff_category_id           uuid references public.tariff_categories (id) on delete restrict,
  entry_method                 text not null default 'manual'
                               constraint bills_entry_method check (entry_method in ('manual', 'document')),
  -- {"<field>": "extracted" | "corrected" | "manual"}; nothing else.
  field_sources                jsonb not null default '{}'::jsonb
                               constraint bills_field_sources_shape check (
                                 jsonb_typeof(field_sources) = 'object'
                                 and octet_length(field_sources::text) <= 1024
                                 and not jsonb_path_exists(field_sources, '$.* ? (@ != "extracted" && @ != "corrected" && @ != "manual")')
                               ),
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now(),

  constraint bills_connection_owner_fk
    foreign key (connection_id, user_id)
    references public.electricity_connections (id, user_id)
    on delete cascade,
  -- Prevents accidental duplicates: one bill per connection and month.
  constraint bills_connection_month_unique unique (connection_id, billing_month),
  constraint bills_id_user_unique unique (id, user_id),
  constraint bills_id_connection_unique unique (id, connection_id)
);

alter table public.bills enable row level security;
revoke all on public.bills from anon, authenticated;

comment on table public.bills is
  'Electricity bills per connection and billing month. Protected by RLS.';

create index bills_user_month_idx on public.bills (user_id, billing_month desc);

create trigger bills_set_updated_at
  before update on public.bills
  for each row execute function public.set_updated_at();

-- Bills keep their owner and connection for life (the columns are not
-- updatable by clients; this also stops privileged roles).
create or replace function public.prevent_bill_reassignment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.connection_id is distinct from old.connection_id or new.user_id is distinct from old.user_id then
    raise exception 'connection_id and user_id of a bill cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger bills_prevent_reassignment
  before update on public.bills
  for each row execute function public.prevent_bill_reassignment();

create table public.bill_register_readings (
  bill_id           uuid not null,
  user_id           uuid not null,
  register          public.meter_register not null,
  previous_reading  numeric(12, 2) constraint bill_register_previous_non_negative check (previous_reading is null or previous_reading >= 0),
  current_reading   numeric(12, 2) constraint bill_register_current_non_negative check (current_reading is null or current_reading >= 0),

  primary key (bill_id, register),
  constraint bill_register_readings_bill_fk
    foreign key (bill_id, user_id)
    references public.bills (id, user_id)
    on delete cascade
);

alter table public.bill_register_readings enable row level security;
revoke all on public.bill_register_readings from anon, authenticated;

comment on table public.bill_register_readings is
  'Official previous/current readings printed on a bill, per register. Separate from user meter readings.';

create index bill_register_readings_user_idx on public.bill_register_readings (user_id);

create table public.bill_line_items (
  id            uuid primary key default gen_random_uuid(),
  bill_id       uuid not null,
  user_id       uuid not null,
  position      smallint not null constraint bill_line_items_position check (position between 0 and 99),
  type          public.bill_line_item_type not null,
  label         text not null
                constraint bill_line_items_label_length check (char_length(btrim(label)) between 1 and 80),
  -- Signed: credits and adjustments in the customer's favour are negative.
  amount_paisa  bigint not null
                constraint bill_line_items_amount_range check (abs(amount_paisa) < 100000000000),

  constraint bill_line_items_bill_fk
    foreign key (bill_id, user_id)
    references public.bills (id, user_id)
    on delete cascade,
  constraint bill_line_items_position_unique unique (bill_id, position)
);

alter table public.bill_line_items enable row level security;
revoke all on public.bill_line_items from anon, authenticated;

comment on table public.bill_line_items is 'Charges on a bill (signed paisa). Protected by RLS.';

create index bill_line_items_user_idx on public.bill_line_items (user_id);

-- -----------------------------------------------------------------------------
-- Privileges and policies: owners manage their own bills completely. Child
-- rows are replaced as a whole when a bill is edited.
-- -----------------------------------------------------------------------------
grant select, delete on public.bills to authenticated;
grant insert (id, user_id, connection_id, billing_month, issue_date, reading_date, due_date, units_billed,
              amount_payable_paisa, amount_after_due_date_paisa, tariff_category_id, entry_method, field_sources)
  on public.bills to authenticated;
grant update (billing_month, issue_date, reading_date, due_date, units_billed,
              amount_payable_paisa, amount_after_due_date_paisa, tariff_category_id, field_sources)
  on public.bills to authenticated;

grant select, delete on public.bill_register_readings to authenticated;
grant insert (bill_id, user_id, register, previous_reading, current_reading)
  on public.bill_register_readings to authenticated;

grant select, delete on public.bill_line_items to authenticated;
grant insert (bill_id, user_id, position, type, label, amount_paisa)
  on public.bill_line_items to authenticated;

create policy "bills: owner can read" on public.bills for select to authenticated
  using (user_id = (select auth.uid()));
create policy "bills: owner can insert" on public.bills for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "bills: owner can update" on public.bills for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "bills: owner can delete" on public.bills for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "bill_register_readings: owner can read" on public.bill_register_readings for select to authenticated
  using (user_id = (select auth.uid()));
create policy "bill_register_readings: owner can insert" on public.bill_register_readings for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "bill_register_readings: owner can delete" on public.bill_register_readings for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "bill_line_items: owner can read" on public.bill_line_items for select to authenticated
  using (user_id = (select auth.uid()));
create policy "bill_line_items: owner can insert" on public.bill_line_items for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "bill_line_items: owner can delete" on public.bill_line_items for delete to authenticated
  using (user_id = (select auth.uid()));
