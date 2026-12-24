-- =============================================================================
-- 0021: whether the bill says its reading was estimated (Phase 4A)
-- =============================================================================
-- The bill investigator marks a bill "worth checking" when its reading was
-- estimated rather than read from the meter (owner decision 3). Nothing in the
-- data recorded that, so the user now answers it from the bill:
--   true  = the bill says the reading was estimated
--   false = the bill says it was read from the meter
--   null  = not answered (the default; existing bills stay null)
-- The app never decides it. RLS policies on bills are unchanged (owner only).
-- =============================================================================

alter table public.bills
  add column reading_estimated boolean;

comment on column public.bills.reading_estimated is
  'User''s answer from the bill: true = reading estimated, false = read from the meter, null = not answered.';

-- Column grants are added to the ones from 0008.
grant insert (reading_estimated) on public.bills to authenticated;
grant update (reading_estimated) on public.bills to authenticated;
