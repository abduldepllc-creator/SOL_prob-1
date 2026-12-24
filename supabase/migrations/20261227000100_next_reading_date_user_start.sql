-- =============================================================================
-- 0020: the start reading a user typed, saved with the next reading date
-- =============================================================================
-- When a cycle has no bill to start from, the user types the start date and
-- meter reading on the estimate, forecast or budget page. Until now only the
-- next reading date was saved (0018), so the dashboard could not rebuild that
-- cycle and showed no forecast. This adds the typed start reading to the same
-- owner-only row. A bill with a later reading date still clears the row
-- (trigger bills_clear_next_reading_date, 0018).
--
-- Null start values = the cycle starts from a bill (as before). Either a total,
-- or a peak and an off-peak reading (time of use), never both.
-- =============================================================================

alter table public.next_reading_dates
  add column start_total    numeric(12, 2),
  add column start_peak     numeric(12, 2),
  add column start_off_peak numeric(12, 2),
  add constraint next_reading_dates_start_values check (
    (start_total is null or start_total >= 0)
    and (start_peak is null or start_peak >= 0)
    and (start_off_peak is null or start_off_peak >= 0)
    and (
      (start_total is null and start_peak is null and start_off_peak is null)
      or (start_total is not null and start_peak is null and start_off_peak is null)
      or (start_total is null and start_peak is not null and start_off_peak is not null)
    )
  );

comment on column public.next_reading_dates.start_total is
  'Start reading the user typed (no bill to start from); null when the cycle starts from a bill.';

-- Column grants are added to the ones from 0018 (RLS policies are unchanged: owner only).
grant insert (start_total, start_peak, start_off_peak) on public.next_reading_dates to authenticated;
grant update (start_total, start_peak, start_off_peak) on public.next_reading_dates to authenticated;
