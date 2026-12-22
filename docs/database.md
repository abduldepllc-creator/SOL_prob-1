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
| `20261223000400_electricity_connections.sql` | `meter_type`, `metering_mode` and `connection_status` enums; `electricity_connections`; owner-change guard |
| `20261223000500_row_level_security.sql` | Privileges and RLS policies for every table |

Rules:

- Name files `YYYYMMDDHHMMSS_snake_case.sql`. Timestamps must be unique and increasing. A unit test enforces this.
- **Never edit a migration once it has been applied.** Make every change in a new migration.
- Every `create table` must have a matching `enable row level security`. A unit test enforces this as well.

## Entity relationships (Phase 1)

```
auth.users 1──1 profiles 1──* electricity_connections *──1 providers
                                         └──────────────*──1 tariff_categories
```

### `profiles`
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | → `auth.users.id`, `on delete cascade` |
| full_name | text | ≤ 80 characters |
| phone | text null | format check |
| locale | text | `en` \| `ur` (Urdu reserved for later) |
| timezone | text | default `Asia/Karachi` |
| created_at / updated_at | timestamptz | `updated_at` set by trigger |

### `providers` / `tariff_categories` (reference data)
These hold a code, name, active flag and sort order, plus a region or a `tariff_sector`. They are
readable by everyone and writable only through migrations or seeds. **They contain no tariff rates.**

### `electricity_connections`
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid | → `profiles.id`, cascade; cannot be changed after insert (trigger) |
| provider_id | uuid | → `providers.id`, restrict |
| tariff_category_id | uuid | → `tariff_categories.id`, restrict |
| nickname | text | 1–60 characters (trimmed) |
| reference_number_ciphertext | text | AES-256-GCM, versioned payload `v1.…` |
| reference_number_fingerprint | text | HMAC-SHA256, unique per user |
| reference_number_last4 | text | masked display |
| meter_type | enum | `single_phase`, `three_phase` |
| metering_mode | enum | `standard`, `time_of_use` (`net_metering` to be added later) |
| sanctioned_load_kw | numeric(8,2) null | > 0 |
| meter_multiplier | numeric(10,4) | default 1, > 0 |
| status | enum | `active`, `inactive` |
| created_at / updated_at | timestamptz | |

Indexes: `(user_id, status, created_at)`, `provider_id`, `tariff_category_id`. Unique
constraints: `(user_id, reference_number_fingerprint)` and `(id, user_id)`. The second lets
future child tables (bills, meter readings and so on) use a composite FK
`(connection_id, user_id)`, so a child row can never point at another user's connection.

## Row Level Security

| Table | anon | authenticated |
|---|---|---|
| providers, tariff_categories | SELECT | SELECT |
| profiles | — | SELECT / UPDATE own row (`id = auth.uid()`) |
| electricity_connections | — | SELECT / INSERT / UPDATE / DELETE own rows (`user_id = auth.uid()`) |

- Policies use `(select auth.uid())`, so the function is evaluated once per statement.
- Table privileges are revoked first and then granted minimally.
- `service_role` (server-only) bypasses RLS and is reserved for admin tasks such as account deletion.
- Deleting an `auth.users` row cascades to the profile and all connections.

## Seed data

`supabase/seed.sql` loads **reference data only**: the 10 providers and the tariff categories.
It is idempotent (`on conflict … do update`). It contains no users, no demo data and no
tariff rates. Rates will only be added in a later phase with a cited, verified source.

## Verifying migrations without Docker

```bash
npm run db:verify
```

This runs every migration and the seed (twice) on a real PostgreSQL engine (PGlite/WASM),
with a minimal stand-in for Supabase's `auth` schema and roles. It then checks:

- the signup trigger;
- RLS isolation between two users;
- that cross-user insert, update and delete are blocked;
- that ownership cannot be transferred;
- the uniqueness and check constraints;
- that anonymous users can only read reference data;
- the cascade delete.

It complements, but does not replace, `supabase db reset` on the real local stack.

## Applying to Supabase

See [setup.md](setup.md#3-supabase-database-optional-in-phases-14).

## Mock adapter

`src/data/mock/` implements the same repository interfaces as the database:

| Database behaviour | Mock equivalent |
|---|---|
| RLS `user_id = auth.uid()` | Every repository method filters by `userId`. Other users' rows return `NOT_FOUND`. |
| FK to providers / categories | Unknown ids are rejected with `VALIDATION`. |
| `unique (user_id, fingerprint)` | `CONFLICT` with a field error on `referenceNumber`. |
| Owner-change trigger | Patches can never change `id`, `userId` or `createdAt`. |
| `updated_at` trigger | Set on every update. |
| Transactions | A callback runs on a deep copy and is committed only if it succeeds. |

Storage: `MOCK_DB_PATH` (default `.data/mock-db.json`, gitignored). If the file cannot be
written, the adapter logs a warning and continues in memory. `MOCK_DB_PERSISTENCE=memory`
forces in-memory mode, which the E2E tests use. `npm run mock:reset` deletes the file so the demo
seed is regenerated on the next start.

## Planned tables (later phases)

These will each arrive as new migrations, with `user_id` and composite FKs to
`electricity_connections (id, user_id)` where they are user-owned:

bills, bill_line_items, meter_readings (one value per register), tariff_versions
(effective-date ranges protected by a `btree_gist` exclusion constraint), tariff_slabs,
tariff_charges, budgets, usage_forecasts (record `tariff_version_id`), alerts, appliances,
documents and ocr_extractions (private Storage bucket, short-lived signed URLs).
