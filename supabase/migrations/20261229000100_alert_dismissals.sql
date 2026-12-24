-- =============================================================================
-- BijliWise · Migration 0022 · Alert dismissals (Phase 4C)
-- =============================================================================
-- In-app alerts are worked out when a page opens, from the user's own data;
-- they are not stored. Only the user's choice to dismiss one is stored here:
-- the alert's key (its type, cycle or bill, and event), its severity when it
-- was dismissed, and how many times it was dismissed. A dismissed alert comes
-- back once, only if its severity is higher (docs/phase-4-plan.md, Phase 4C).
--
-- Owner only. Rows are never deleted by the user; they go with the connection.

create table public.alert_dismissals (
  user_id        uuid not null,
  connection_id  uuid not null,
  alert_key      text not null
                 constraint alert_dismissals_key_format check (alert_key ~ '^[a-z_]+:[a-z0-9:._-]{1,160}$'),
  severity       smallint not null
                 constraint alert_dismissals_severity_range check (severity between 1 and 9),
  dismiss_count  smallint not null default 1
                 constraint alert_dismissals_count_range check (dismiss_count between 1 and 2),
  dismissed_at   timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  primary key (connection_id, alert_key),

  -- The connection must belong to the same user (FK on the owner pair).
  constraint alert_dismissals_connection_owner_fk
    foreign key (connection_id, user_id)
    references public.electricity_connections (id, user_id)
    on delete cascade
);

-- RLS on and default access removed in the same file that creates the table.
alter table public.alert_dismissals enable row level security;
revoke all on public.alert_dismissals from anon, authenticated;

comment on table public.alert_dismissals is
  'Which in-app alerts a user dismissed (key, severity at dismissal, times dismissed). Alerts themselves are not stored. Owner-only via RLS.';

create index alert_dismissals_user_idx on public.alert_dismissals (user_id);

create trigger alert_dismissals_set_updated_at
  before update on public.alert_dismissals
  for each row execute function public.set_updated_at();

grant select on public.alert_dismissals to authenticated;
grant insert (user_id, connection_id, alert_key, severity) on public.alert_dismissals to authenticated;
grant update (severity, dismiss_count, dismissed_at) on public.alert_dismissals to authenticated;

create policy "alert_dismissals: owner can read" on public.alert_dismissals for select to authenticated
  using (user_id = (select auth.uid()));
create policy "alert_dismissals: owner can insert" on public.alert_dismissals for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "alert_dismissals: owner can update" on public.alert_dismissals for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
