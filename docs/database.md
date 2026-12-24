# BijliWise database

The production database is **Supabase PostgreSQL**. It is built entirely from the
repository's migrations, never by hand in the dashboard. In Phases 1–4 the app runs on
a local mock adapter that follows the same model.

## Migrations

All schema changes live in `supabase/migrations/` and are applied in filename order.

| File | Contents |
|---|---|
| `20261223000100_extensions_and_utilities.sql` | `pgcrypto`, `btree_gist`, and the `set_updated_at()` trigger function |
| `20261223000200_profiles.sql` | `profiles` (1:1 with `auth.users`, cascade delete), signup trigger `handle_new_user()` |
| `20261223000300_reference_data.sql` | `providers`, `tariff_sector` enum, `tariff_categories` (labels only, **no rates**) |
| `20261223000400_electricity_connections.sql` | `meter_type` and `connection_status` enums; `electricity_connections`; owner-change guard |
| `20261223000500_row_level_security.sql` | Minimal privileges and RLS policies for the tables above |
| `20261223000600_meters.sql` | `metering_mode` enum; `meters` with its own RLS, grants and policies; one-active-meter index; "connection needs a meter" check |
| `20261223000700_meter_readings.sql` | `meter_readings` and `reading_register_values` (append-only); insert checks; meter settings lock |
| `20261223000800_bills.sql` | `bills`, `bill_register_readings`, `bill_line_items` |
| `20261223000900_documents.sql` | `documents` (uploaded bills and meter photos; metadata only, files live in Storage) |
| `20261223001000_ocr_extractions.sql` | `ocr_extractions` (how a bill was read; **no text column**) |
| `20261223001100_meter_setting_corrections.sql` | `meter_setting_corrections` (recorded corrections of mode/multiplier); `replace_meter()` |
| `20261223001200_storage.sql` | Private `bijliwise-documents` bucket and its owner-only policies |
| `20261224000100_meter_periods_no_overlap.sql` | Exclusion constraint `meters_no_overlapping_periods`: a connection's meters cover non-overlapping `[installed_at, removed_at)` ranges (null = unbounded) |
| `20261224000200_reference_data_and_tariff_status.sql` | Providers (adds TESCO, HAZECO) and categories delivered by migration; retires the three residential sub-categories; `residential_status` enum and connection columns (`residential_status`, `residential_status_confirmed_at`, `residential_status_hint`, `is_prepaid`, `has_net_metering`); `bills.mdi_kw` |
| `20261224000300_tariff_reference.sql` | Tariff reference tables (**structure only, no rates**): `tariff_sources`, `tariff_versions`, `tariff_charges`, `tariff_adjustments`, `tariff_adjustment_providers`, `tax_rules`, `tax_rule_provider_exclusions`; approved-only RLS; freeze triggers |
| `20261224000400_tariff_uncertain_start_and_peak_periods.sql` | `tariff_versions.effective_from_uncertain_until` (a start date that is not stated); `tariff_peak_periods` (display-only peak hours, approved-only RLS, frozen with the version); `tariff_sources_not_synthetic` (refuses the app's synthetic test sources). **No rates, no hours.** |
| `20261225000100_unit_budgets.sql` | `unit_budgets`: one active unit budget per connection, owner-only, **units only (no rupee column)** |
| `20261226000100_tariff_replacement_and_next_reading_dates.sql` | `tariff_adjustments.unconfirmed_exemptions`; `tariff_versions.replaces_version_id/_code` and the replacement trigger (backdated tariffs); `next_reading_dates` (the next reading date a user confirmed, cleared by a new bill) |
| `20261226000200_approved_tariffs_2026.sql` | **The owner-approved real rows (round 5):** 10 sources, 24 versions (CY2026-V1 and V2 for 12 providers), 314 charges, 4 adjustments (QTA Q2, QTA Q3, FFCA Dec-2026, FFCA Jan–Feb 2027), 2 tax rules. Generated from `src/data/reference/approved-tariffs.ts` and checked against it by a test. See [tariff-review-2026.md](tariff-review-2026.md) §0e. |
| `20261227000100_next_reading_date_user_start.sql` | `next_reading_dates.start_total / start_peak / start_off_peak`: the start reading a user typed (no bill), saved with the date so the dashboard can show that cycle's forecast; check `next_reading_dates_start_values` |
| `20261228000100_bill_reading_estimated.sql` | **Phase 4A.** `bills.reading_estimated` (boolean, null = not answered): the user's answer from the bill to "was the reading estimated?". Used by the bill investigator; column grants for insert and update; RLS unchanged |
| `20261229000100_alert_dismissals.sql` | **Phase 4C.** `alert_dismissals`: which in-app alert a user dismissed, at what severity, and how often (at most twice). Owner-only RLS, default access revoked in the same file, no DELETE. Alerts themselves are not stored: they are worked out when a page opens |

Rules:

- Name files `YYYYMMDDHHMMSS_snake_case.sql`. Timestamps must be unique and increasing. A unit test enforces this.
- **The migrations above are frozen.** 0100–0600 were edited once, with approval, before they
  were ever applied to a Supabase project (Phase 1 corrections); 0700–1200 were frozen when
  Phase 2 was committed; `20261224000100`–`000300` were frozen when Phase 3 Part B was committed, `20261224000400` in round 3, and `20261225000100` in round 4. Every schema change goes in a **new** migration file. A unit test
  stores a hash of each frozen file and fails if one changes, and fails if a migration file is
  missing from its list, so a new migration must be added there when it is committed.
- **Lock every table down in the migration that creates it**: directly after `create table`,
  run `alter table … enable row level security;` and `revoke all on … from anon, authenticated;`.
  Supabase grants ALL on new `public` tables to `anon` and `authenticated` by default. Without
  the lock-down, a table would be reachable through the API until a later migration ran, for
  example if that migration failed or was applied separately. Grant privileges and add policies
  afterwards. A unit test checks the source, and `npm run db:verify` checks the result after
  every migration.

## Entity relationships

```
auth.users 1──1 profiles 1──* electricity_connections 1──* meters (at most one active)
                                     │  *──1 providers          │  1──* meter_readings 1──* reading_register_values
                                     │  *──1 tariff_categories  │  1──* meter_setting_corrections
                                     │
                                     ├─ 1──* bills 1──* bill_register_readings
                                     │          ├─ 1──* bill_line_items
                                     │          └─ 1──0..1 ocr_extractions
                                     └─ 1──* documents ─ 0..1 bill or 0..1 meter_reading
                                                     └─ file in Storage bucket bijliwise-documents
```

Every user-owned child table carries `user_id` and points at its parent with a **composite
FK that includes `user_id`** (for example `(connection_id, user_id) → electricity_connections
(id, user_id)`), so no row can link to another user's record even with a guessed id.

### `profiles`
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | → `auth.users.id`, `on delete cascade` |
| full_name | text | ≤ 80 characters; client-updatable |
| phone | text null | format check; client-updatable |
| locale | text | `en` \| `ur` (Urdu reserved for later) |
| timezone | text | default `Asia/Karachi` |
| created_at / updated_at | timestamptz | `updated_at` set by trigger |

### `providers` / `tariff_categories` (reference data)
These hold a code, name, active flag and sort order, plus a region or a `tariff_sector`. They are
readable by everyone and writable only through migrations or seeds. **They contain no tariff rates.**

A tariff category is the **billing class** only (residential, commercial and so on). It never
says how a meter records consumption. Time-of-use belongs to the meter (`meters.metering_mode`),
so there is no "Time of Use" category. ID `c1000000-…-000000000005` (formerly `RESIDENTIAL_TOU`)
is retired and must not be reused.

Since migration 0014 these rows are delivered by a **migration** (`on conflict do nothing`), because
`seed.sql` does not run in production; the seed keeps the same rows for local use. There are 12
providers (TESCO and HAZECO added; DESCO deliberately not). `RESIDENTIAL_PROTECTED`,
`RESIDENTIAL_NON_PROTECTED` and `RESIDENTIAL_LIFELINE` are **retired** (`is_active = false`, rows
kept so bills printed with them keep their value). Protected / unprotected / lifeline is a status
that can change, so it is stored per connection instead (below). Migration 0014 moved any connection
on a retired sub-category to `RESIDENTIAL` and kept the old value only in `residential_status_hint`.

### Connection tariff details (0014)
- `residential_status` (`lifeline` / `protected` / `unprotected`): what the **user confirms from
  their bill**. The app never derives it, even though the definition is now sourced (S.R.O.
  46(I)/2026 Annex-V). `residential_status_confirmed_at` is set exactly when it is set (CHECK).
- `residential_status_hint`: unconfirmed value carried over from a retired sub-category. Never
  used for estimates; cleared when the user confirms a status.
- `is_prepaid`, `has_net_metering`: user-declared. Either one means no estimate.
- `bills.mdi_kw`: maximum demand printed on time-of-use bills (owner-writable column grant).
  Sanctioned load and supply phase reuse the existing `sanctioned_load_kw` and `meter_type`.

### Tariff reference tables (0015)
Shared reference data: `authenticated` may SELECT, nobody but the service role writes, `anon` has
nothing. **Row level security shows users approved rows only**, so a draft or withdrawn tariff can
never reach an estimate made with a user's credentials (the estimate service and engine also skip
anything not approved).

| Table | Holds |
|---|---|
| `tariff_sources` | Title, `https` URL, issuer, notification number and date, date checked |
| `tariff_versions` | One notified tariff for one provider and category: `[effective_from, effective_to)`, `effective_from_basis` (`stated` / `derived`), minimum charges, `status` (`draft` / `approved` / `withdrawn`), `approved_at`, `approved_by` |
| `tariff_charges` | Per slab: `rate_class` (`lifeline`, `protected`, `unprotected`, `time_of_use`), register, `slab_method` (`whole_slab` / `telescopic`), unit range, energy rate (Rs/kWh), fixed charge and `fixed_charge_basis` (`none`, `per_connection_month`, `per_kw_sanctioned`, `per_kw_billing_demand` with `billing_demand_share`), source page |
| `tariff_adjustments` (+ `tariff_adjustment_providers`) | FCA/FFCA and QTA: Rs/kWh (may be negative), billing months, exemptions, providers |
| `tax_rules` (+ `tax_rule_provider_exclusions`) | Per tax/duty/fee: `treatment` (`estimate`, `not_included`, `note_only`), rate %, note threshold, providers it does not apply to |

Integrity:
- `tariff_versions_no_overlapping_approved`: two **approved** versions of one provider and category
  never overlap (drafts may, as proposals).
- Approval needs `approved_at` and `approved_by`, at least one charge, and no overlapping slabs.
- **Approved rows are frozen** (triggers): only `status` may change, and only to `withdrawn`;
  approved rows cannot be deleted; charges and provider links of an approved parent cannot be
  added, changed or removed. A correction is a new version.
- No migration loads rates yet; a unit test fails if one does (change it deliberately when the
  owner approves real rates).

### Uncertain start dates, peak periods, no synthetic data (0016)
- `tariff_versions.effective_from_uncertain_until`: set when the source gives no start date. The
  version is stored from the earliest day it can have started (so approved versions still never
  overlap), and the true start lies in `[effective_from, effective_from_uncertain_until)`. Check:
  after `effective_from`, not after `effective_to`, and only with `effective_from_basis = 'derived'`.
  The estimate engine also shows the preceding version for any period touching the window.
- `tariff_peak_periods`: `version_id`, `source_id` (its own source, since K-Electric's hours come
  from KE's published schedule), `month_from`/`month_to` (1–12, may wrap the year end),
  `starts_at`/`ends_at` (local time, `ends_at > starts_at`), source page, notes. Display only.
  Same rules as `tariff_charges`: users see rows of approved versions only; rows of an approved
  version cannot be added, changed or removed (`tariff_parent_status` now covers this table).
- `tariff_sources_not_synthetic`: a source whose URL is on the reserved `.invalid` domain or whose
  title contains "synthetic" is refused, so the mock adapter's synthetic rates can never be
  loaded into a real database.

### `unit_budgets` (0017)
- One row per budget: `id`, `user_id`, `connection_id`, `units` (numeric(10,2), above 0 and at most
  100,000), `status` (`active` or `ended`), `ended_at` (set exactly when ended), timestamps.
- **Units only.** There is no rupee column: rupee budgets stay off until every charge is confirmed.
- One active budget per connection: partial unique index `unit_budgets_one_active_per_connection`.
- Composite FK `(connection_id, user_id)` → `electricity_connections (id, user_id)`, on delete
  cascade, so a budget can only point at its owner's connection.
- Trigger `unit_budgets_freeze_ended`: an ended budget cannot be changed. Removing a budget ends it.
- RLS enabled and default access revoked in the same file. Grants: SELECT; INSERT (`user_id`,
  `connection_id`, `units`); UPDATE (`units`, `status`, `ended_at`); no DELETE. Owner-only policies.

### `alert_dismissals` (0022)
- One row per dismissed alert: `user_id`, `connection_id`, `alert_key` (for example `bill_due:<bill id>`,
  `limit:<cycle start>:200`; check `^[a-z_]+:[a-z0-9:._-]{1,160}$`), `severity` (1–9, the severity when last
  dismissed), `dismiss_count` (1 or 2), `dismissed_at`, timestamps.
- Primary key `(connection_id, alert_key)`: one row per alert and connection.
- Composite FK `(connection_id, user_id)` → `electricity_connections (id, user_id)`, on delete cascade, so a
  dismissal can only point at its owner's connection.
- RLS enabled and default access revoked in the same file. Grants: SELECT; INSERT (`user_id`, `connection_id`,
  `alert_key`, `severity`); UPDATE (`severity`, `dismiss_count`, `dismissed_at`); no DELETE. Owner-only policies.
  The key cannot be changed after insert.
- Rules (in the app, `src/domain/alerts/alerts.ts`): a dismissed alert comes back once, only at a higher severity;
  dismissed again (count 2), it stays hidden. A new cycle or a new bill has new keys, so it starts fresh.

### Backdated replacement, unconfirmed exemptions (0018)
- `tariff_adjustments.unconfirmed_exemptions`: groups for which no official source settles whether they pay the
  adjustment. The app charges them nothing and lists the adjustment as "not included". Check
  `tariff_adjustments_exemptions_disjoint`: a group cannot be both exempt and unconfirmed.
- `tariff_versions.replaces_version_id` (FK, on delete restrict) and `replaces_version_code` (both or neither, never
  itself). Trigger `tariff_versions_check_replacement`: same provider and category, the code matches, and a
  replacement cannot be approved while the replaced version is still approved.
- Procedure for a tariff notified late that applies from an earlier date (one transaction): insert the new rows as
  draft (a shortened copy of the old version, and the new version), withdraw the old version, approve the new rows.
  Approved rows stay frozen: the old version only changes status. Steps: [tariff-update.md](tariff-update.md).

### `next_reading_dates` (0018)
- One row per connection: `connection_id` (PK), `user_id`, `cycle_start`, `next_reading_date`, timestamps. Check
  `next_reading_dates_range`: after the cycle start and at most 62 days after it.
- Composite FK `(connection_id, user_id)` → `electricity_connections (id, user_id)`, on delete cascade.
- RLS enabled and default access revoked in the same file. Grants: SELECT, DELETE; INSERT (`connection_id`,
  `user_id`, `cycle_start`, `next_reading_date`); UPDATE (`cycle_start`, `next_reading_date`). Owner-only policies.
- Trigger `bills_clear_next_reading_date` (after insert, or update of `reading_date`, on `bills`; SECURITY INVOKER):
  a bill whose reading date is after the saved cycle start starts a new cycle, so the saved row is deleted.
- The app uses a saved date only while its `cycle_start` equals the current cycle start.
- 0020 adds `start_total`, or `start_peak` and `start_off_peak` (never both, all ≥ 0): the start reading the user
  typed when there is no bill. Null when the cycle starts from a bill. Column grants for INSERT and UPDATE added.

### `electricity_connections`
The supply point on the bill.

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | chosen by the server before insert (the ciphertext is bound to it) |
| user_id | uuid | → `profiles.id`, cascade; cannot be changed after insert (trigger) |
| provider_id | uuid | → `providers.id`, restrict |
| tariff_category_id | uuid | → `tariff_categories.id`, restrict |
| nickname | text | 1–60 characters (trimmed) |
| reference_number_ciphertext | text | `v1.<kid>.<iv>.<tag>.<ct>`, AES-256-GCM, bound to `user_id` + `id`; strict format CHECK |
| reference_number_fingerprint | text | HMAC-SHA256, base64url, exactly 43 characters; unique per user |
| reference_number_fingerprint_key_version | text | id of the HMAC key that produced the fingerprint |
| reference_number_last4 | text | masked display |
| meter_type | enum | supply phase: `single_phase`, `three_phase` |
| sanctioned_load_kw | numeric(8,2) null | > 0 |
| status | enum | `active`, `inactive` |
| created_at / updated_at | timestamptz | |

Indexes: `(user_id, status, created_at)`, `provider_id`, `tariff_category_id`. Unique
constraints: `(user_id, reference_number_fingerprint)` and `(id, user_id)`. The second lets
child tables use a composite FK `(connection_id, user_id)`, so a child row can never point at
another user's connection. `meters` already does this.

The ciphertext CHECK allows only the current payload: version `v1`, a key id, a 16-character IV
(12 bytes), a 22-character tag (16 bytes) and 8–32 characters of ciphertext (a normalized
reference number is 6–24 characters). Plaintext, the old 4-part payload and truncated tags are
rejected. A new payload version needs a new migration that relaxes this check. See
[security.md](security.md).

### `meters`
The physical device that records a connection's consumption. A connection has many meters over
time but **at most one active meter** (`removed_at is null`).

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| connection_id | uuid | with `user_id`: composite FK → `electricity_connections (id, user_id)`, cascade |
| user_id | uuid | denormalized owner for RLS; the FK guarantees it equals the connection's owner |
| serial_number | text null | optional, format check |
| metering_mode | enum | `standard`, `time_of_use`; **the only source of truth for time-of-use** (`net_metering` later) |
| multiplier | numeric(10,4) | default 1, > 0 |
| installed_at | date null | null when unknown (for example, the meter in place when the connection was added) |
| removed_at | date null | null = active; must be ≥ `installed_at` |
| created_at / updated_at | timestamptz | `updated_at` set by trigger |

- Partial unique index `meters_one_active_per_connection (connection_id) where removed_at is null`.
- A trigger forbids moving a meter to another connection or owner.
- A deferred constraint trigger (`electricity_connections_require_active_meter`) rejects, at
  commit, any new connection that has no active meter. A connection and its first meter must be
  inserted in the same transaction. In Phase 5 that means one RPC or server-side transaction.
- Replacing a meter means setting `removed_at` on the old meter and inserting the new one.
  Meters are never deleted on their own; they go with their connection.
- Each metering mode maps to registers (`standard → total`, `time_of_use → peak + off_peak`).
  Meter readings reference `(meter_id, connection_id)` (unique key
  `meters_id_connection_unique`) and store one value per register.
- **Settings lock** (0700): once a meter has readings, trigger
  `meters_lock_settings_with_readings` rejects direct changes to `metering_mode` and
  `multiplier`. Changing them would silently re-price every past interval. A physical change
  goes through `replace_meter()`; a setting that was entered wrongly goes through
  `meter_setting_corrections` (below), which records it.

### `meter_readings` and `reading_register_values` (0700)
The user's own readings, separate from the readings printed on bills.

| Column | Notes |
|---|---|
| id, user_id, connection_id, meter_id | composite FKs `(meter_id, connection_id) → meters`, `(connection_id, user_id) → electricity_connections`; cascade |
| read_at | timestamptz; not in the future; within the meter's install/removal dates (Asia/Karachi days) |
| kind | `regular`, `opening` (new meter), `closing` (old meter) |
| source | `manual_entry`, `meter_replacement`, `correction` |
| status | `confirmed`, `unconfirmed` (kept but not used in calculations) |
| supersedes_id | a correction points at the reading it replaces (same meter); each reading can be superseded once; requires `source = correction` and a `correction_reason` |
| notes, created_at | |

`reading_register_values`: `(reading_id, register)` primary key, `value numeric(12,2) ≥ 0`,
`rolled_over` and `dial_digits` (4–9, required when rolled over).

Rules enforced in SQL:

- **Append-only.** Clients have no UPDATE or DELETE privilege. A trigger also rejects UPDATE,
  and allows DELETE only when it comes from a cascade (`pg_trigger_depth() > 1`), so deleting a
  connection or an account still removes everything.
- No two current (non-superseded) readings of a meter at the same instant. The insert trigger
  locks the meter row (`FOR UPDATE`) so the check cannot race. A correction may reuse the time
  of the reading it supersedes.
- Register values can only be inserted in the same transaction as their reading, and a
  deferred constraint trigger checks at commit that the registers match the meter's metering
  mode (total, or peak + off-peak).
- Comparisons with the previous and next reading (lower values, rollover, unusual jumps) are
  done in the service, because they need a choice from the user; they are warnings or prompts,
  not constraints.

### `meter_setting_corrections` (1100)
A record of a corrected `metering_mode` or `multiplier`: `setting`, `old_value` (filled by a
BEFORE trigger from the meter), `new_value`, `reason`, `created_at`. An AFTER trigger applies the
new value to the meter (the settings lock allows it because it runs at trigger depth 2).
Append-only like readings.

### `replace_meter(...)` (1100)
`SECURITY INVOKER`, so RLS applies as the calling user. In one transaction it inserts the old
meter's closing reading, sets its `removed_at`, inserts the new meter and its opening reading.
This satisfies the one-active-meter index without a moment with two active meters. EXECUTE is
revoked from `public` and `anon` and granted to `authenticated` only.

### `bills`, `bill_register_readings`, `bill_line_items` (0800)
| Column | Notes |
|---|---|
| billing_month | `date`, must be the first day of the month; **unique per connection** |
| issue_date, reading_date, due_date | optional dates |
| units_billed | `numeric(12,2)` |
| amount_payable_paisa, amount_after_due_date_paisa | `bigint` paisa (integer money) |
| tariff_category_id | optional → `tariff_categories` |
| entry_method | `manual` or `document` |
| field_sources | jsonb object, at most 1 KB; every value is `extracted`, `corrected` or `manual` (keys are checked by the app) |
| reading_estimated | 0021: `true` = the bill says the reading was estimated, `false` = read from the meter, `null` = not answered. Typed by the user; never decided by the app |

`bill_register_readings` holds the previous/current reading per register as printed on the bill.
`bill_line_items` holds `type` (energy, fixed charges, FPA, quarterly adjustment, taxes,
arrears, credit, other), `label` and a **signed** `amount_paisa`. A trigger forbids moving a bill
to another connection or owner. Consistency checks (units vs readings, charges vs total) are
warnings in the app, never constraints: a bill is always saved as the user entered it.

### `documents` (0900)
Metadata for an uploaded file: `kind` (`bill`, `meter_photo`), `mime_type`, `byte_size`,
`storage_path` and an optional `bill_id` or `reading_id` (never both).

- `storage_path` must be `<user_id>/<uuid>.<ext>` with the owner's own id as the folder (CHECK).
- Composite FKs tie the bill or reading to the **same user and connection**; deleting the bill,
  reading or connection deletes the row (cascade).
- Once attached, a document cannot be moved to another bill or reading (trigger).
- **The file itself is not deleted by the database.** The app deletes stored files after the
  record is gone, and removes uploads never attached to anything after 24 hours (see the sweep
  in known-issues).

### `ocr_extractions` (1000)
One row per bill read from a document: `engine` (`pdf_text`, `tesseract`), `parser_id`,
`parser_tested_on_real_sample`, `page_count`, `duration_ms`, `field_confidence` (jsonb of numbers
0–1, at most 1 KB) and `reference_check` (`match`, `mismatch`, `not_detected`).
**There is no column for the recognised text** and no column for the detected reference number;
the app never sends either to the server for storage. The document FK uses
`on delete set null (document_id)` so removing the file keeps the record of how the bill was read.

## Storage (1200)

Bucket `bijliwise-documents`: **private**, `file_size_limit` 10 MB, `allowed_mime_types`
`image/jpeg`, `image/png`, `image/webp`, `application/pdf`.

| Policy | Who |
|---|---|
| SELECT | `authenticated`, only objects whose first folder is their own `auth.uid()` |
| DELETE | same |
| INSERT / UPDATE | **none for clients** |

Uploads go only through the app's server route (`POST /api/uploads`), which checks size and the
real file signature and strips photo metadata before storing. In Phase 5 that route will write
with a server-only credential. Files are served only through `GET /api/files/[id]`, which checks
ownership. Signed URLs are not used.

## Row Level Security and privileges

| Table | anon | authenticated |
|---|---|---|
| providers, tariff_categories | SELECT | SELECT |
| profiles | — | SELECT own row; UPDATE own row, columns `full_name`, `phone` only |
| electricity_connections | — | SELECT / INSERT / UPDATE / DELETE own rows (`user_id = auth.uid()`) |
| meters | — | SELECT own; INSERT own (columns listed in 0600, not `id`/timestamps); UPDATE `serial_number`, `metering_mode`, `multiplier`, `installed_at`, `removed_at` (mode and multiplier locked once readings exist); no DELETE |
| meter_readings, reading_register_values | — | SELECT own; INSERT own (listed columns); **no UPDATE, no DELETE** (append-only) |
| meter_setting_corrections | — | SELECT own; INSERT own (`old_value` is filled by the trigger); no UPDATE/DELETE |
| bills | — | SELECT / DELETE own; INSERT and UPDATE own, listed columns only (not `user_id`, `connection_id` on update) |
| bill_register_readings, bill_line_items | — | SELECT / INSERT / DELETE own (an edit replaces the rows) |
| documents | — | SELECT / INSERT / DELETE own; UPDATE `bill_id`, `reading_id` only (attach once) |
| ocr_extractions | — | SELECT / INSERT own |
| unit_budgets | — | SELECT own; INSERT own (`user_id`, `connection_id`, `units`); UPDATE `units`, `status`, `ended_at`; no DELETE |
| next_reading_dates | — | SELECT / DELETE own; INSERT own (listed columns); UPDATE `cycle_start`, `next_reading_date` |
| alert_dismissals | — | SELECT own; INSERT own (`user_id`, `connection_id`, `alert_key`, `severity`); UPDATE `severity`, `dismiss_count`, `dismissed_at`; no DELETE |
| function `replace_meter` | — | EXECUTE (SECURITY INVOKER) |
| storage.objects in `bijliwise-documents` | — | SELECT / DELETE objects in their own folder; no INSERT/UPDATE |

- Policies use `(select auth.uid())`, so the function is evaluated once per statement.
- `service_role` (server-only) bypasses RLS and is reserved for admin tasks such as account deletion.
- Deleting an `auth.users` row cascades to the profile, all connections, meters, readings, corrections,
  bills, document rows, unit budgets and saved next reading dates. Stored files are removed by the app (see Storage).
- Clients can still write connection rows directly. Moving those writes behind the server or an
  RPC is scheduled for Phase 5 (see [known-issues.md](known-issues.md)).

## Seed data

`supabase/seed.sql` loads **reference data only**: the 12 providers and the 9 tariff categories (3 retired).
It is idempotent (`on conflict … do update`). It contains no users, no demo data and no
tariff rates. Rates will only be added in a later phase with a cited, verified source.

## Verifying migrations without Docker

```bash
npm run db:verify
```

This runs on a real PostgreSQL engine (PGlite/WASM), with a stand-in for Supabase's `auth`
schema and roles. **It also sets up Supabase's default privileges**: every new table and
function in `public` is granted to `anon`, `authenticated` and `service_role`. It then:

1. Self-tests that setup by showing that a freshly created table really is exposed.
2. Applies the migrations **one at a time**. After each one it fails if any table has RLS
   disabled, if `anon`/`authenticated`/`PUBLIC` hold any privilege that is not on the
   allow-list, or if a `SECURITY DEFINER` function is executable by clients.
3. Checks that the final privileges match the allow-list exactly.
4. Applies the seed twice and checks that no tariff category duplicates time-of-use.
5. Exercises:
   - the signup trigger;
   - RLS isolation between two users;
   - blocked cross-user writes and ownership transfer;
   - the ciphertext and fingerprint format checks;
   - the meter rules: atomic creation, one active meter, replacement history, cross-user
     attachment, no direct delete, no forged timestamps;
   - profile column grants;
   - anonymous access;
   - Phase 2: append-only readings (no update/delete, cascade still works), duplicate times,
     future and out-of-range dates, register/mode mismatch, values added later, cross-user
     readings and corrections, the meter settings lock, recorded corrections, atomic
     `replace_meter`, one bill per month, cross-user bills/line items/documents/extractions,
     storage path checks, document reattachment, the OCR metadata limits (no text column), and
     the storage bucket and its owner-only policies (on a stand-in `storage` schema);
   - the cascade delete of a whole account, including every Phase 2 table.

It complements, but does not replace, `supabase db reset` on the real local stack. For what
only a real Supabase project can confirm, see [known-issues.md](known-issues.md).

## Applying to Supabase

See [setup.md](setup.md#3-supabase-database-optional-in-phases-14).

## Mock adapter

`src/data/mock/` implements the same repository interfaces as the database:

| Database behaviour | Mock equivalent |
|---|---|
| RLS `user_id = auth.uid()` | Every repository method filters by `userId`. Other users' rows return `NOT_FOUND`; other users' meters are never returned. |
| FK to providers / categories | Unknown ids are rejected with `VALIDATION`. |
| `unique (user_id, fingerprint)` | `CONFLICT` with a field error on `referenceNumber`. |
| Owner-change triggers | Patches can never change `id`, `userId` or `createdAt`. |
| Connection + first meter in one transaction | `connections.create` writes both in one mock transaction. |
| One active meter | Edits correct the active meter in place; no second active meter is created. |
| Meter cascade | Deleting a connection deletes its meters, readings, corrections, bills, documents (and then their files), unit budgets, the saved next reading date and alert dismissals. |
| `next_reading_dates`, `bills_clear_next_reading_date` | `mock-next-reading-repository.ts` (same range check, owner only); the mock bill repository clears the row on create and update exactly as the trigger does. Removed with the connection. |
| `alert_dismissals` (0022) | `mock-alert-dismissal-repository.ts`: same key and severity checks, at most two dismissals per alert, another user's connection returns `NOT_FOUND`. Mock schema version 7: an older local file database needs `npm run mock:reset`. |
| `unit_budgets_one_active_per_connection`, frozen ended budgets | `mock-budget-repository.ts`: `setActive` updates the active budget or creates one; `endActive` ends it. Another user's connection returns `NOT_FOUND`. |
| Append-only readings, duplicate times, settings lock, one bill per month | Same checks in `mock-reading-repository.ts` / `mock-bill-repository.ts`, with the same error codes the services map from SQL. |
| `replace_meter` | One mock transaction: closing reading, old meter removed, new meter, opening reading. |
| Storage bucket | `MockFileStorage`: files under `MOCK_UPLOADS_DIR` (default `.data/uploads`, gitignored), or in memory with `MOCK_DB_PERSISTENCE=memory`. Paths are validated strictly. |
| `updated_at` trigger | Set on every update. |
| Transactions | A callback runs on a deep copy and is committed only after it has been written to disk. A callback that returns an error result is rolled back. |

Storage and failure behaviour:

- **Single process only.** State is cached in the server process and there is no
  cross-process lock. If the file changes underneath a running server, the next write fails
  with an error instead of overwriting the other change.
- **Never use the mock adapter on Vercel or any serverless host.** Those file systems are
  read-only or per-instance, every instance has its own memory, and data disappears on cold
  start. Production refuses the mock adapter (see [security.md](security.md)).
- `MOCK_DB_PERSISTENCE` is chosen once at startup:
  - `file` (default) writes `MOCK_DB_PATH` (default `.data/mock-db.json`, gitignored) through a
    temp file, `fsync` and an atomic rename. On Windows, a rename refused with EPERM/EBUSY/EACCES
    is retried briefly and then fails clearly. There is no non-atomic fallback.
  - `memory` (used by the E2E tests) writes nothing and logs a warning at startup.
- A failed write rejects, rolls back, and reaches the user as an `UNAVAILABLE` error. It is never
  reported as success, and the database never silently switches to memory.
- A corrupt, unreadable or outdated file (for example after a mock schema change) is **never
  overwritten or re-seeded**. Startup fails with instructions. Phase 2 raised the mock schema
  version to 3 (new collections for readings, bills, documents, OCR metadata and corrections), so
  a Phase 1 file is refused until it is reset. Phase 3 round 4 raised it to 5 (`unitBudgets`), so a
  round-3 file is refused too. Round 5 raised it to 6 (`nextReadingDates`). `npm run mock:reset` (with the dev
  server stopped) deletes the file and any leftover temp files, so fresh demo data is seeded on
  the next start.

## Planned tables (later phases)

These will each arrive as new migrations, with `user_id` and composite FKs where they are
user-owned: usage_forecasts (record the `tariff_versions.id` used), appliances.
The tariff tables arrived in Phase 3 (0015), unit budgets in 0017, alert dismissals in 0022 (alerts themselves are
worked out, not stored).
