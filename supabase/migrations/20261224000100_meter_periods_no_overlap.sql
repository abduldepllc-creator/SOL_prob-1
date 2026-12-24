-- =============================================================================
-- BijliWise · Migration 0013 · Meter periods may not overlap
-- =============================================================================
-- Closes known issue "Meters": two meters of one connection could claim the
-- same days, so a reading or bill could belong to either of them.
--
-- A meter covers the half-open date range [installed_at, removed_at):
--   - the day a meter is replaced belongs to the NEW meter (replace_meter()
--     sets old.removed_at = new.installed_at = the replacement day);
--   - a missing installed_at means "since before anything we know", a missing
--     removed_at means "still installed". Both are unbounded, so a meter with
--     unknown dates overlaps every other meter that could share its days.
--
-- No production data exists yet (Phase 5 has not started), so the constraint
-- is added directly. If this ever runs against data that already overlaps, it
-- fails and nothing is changed; fix the dates first, never drop the check.
-- btree_gist (migration 0001) provides gist equality on uuid.

alter table public.meters
  add constraint meters_no_overlapping_periods
  exclude using gist (
    connection_id with =,
    daterange(installed_at, removed_at, '[)') with &&
  );

comment on constraint meters_no_overlapping_periods on public.meters is
  'Meters of one connection cover non-overlapping [installed_at, removed_at) ranges; null dates are unbounded.';
