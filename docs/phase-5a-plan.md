# Phase 5A plan: real database and login (Supabase)

**Status: PLAN ONLY. No Phase 5A code is written. Nothing here starts until the owner approves it.**
Written 2026-12-24, after Phase 3 was merged (tag `phase-3-complete`). Phase 4 waits until 5A is done.

## Goal

Replace the local mock adapter with a real Supabase database and real login, with the same screens and the same rules:
every call checks the signed-in user, another user's record is "not found", tariff tables are read-only for users,
committed migrations are never edited.

**In 5A:** database, login, sign-up, sign-out, password reset, Row Level Security tested with two real test users,
encryption keys for reference numbers, separate development and production projects, backup and a restore test, account
deletion, data export, a privacy notice.

**Out of 5A:** bill photo and PDF file storage (uploads stay on the mock adapter's local files and are switched off
with the Supabase adapter until a later phase), all Phase 4 features (bill change investigator, usage simulator, alerts),
public launch (no public sign-ups, no hosting for strangers), payments, automatic tariff scraping.

## Facts checked on Supabase's pages (2026-12-24)

Sources: [pricing](https://supabase.com/pricing), [free plan](https://supabase.com/docs/guides/platform/free-plan),
[backups](https://supabase.com/docs/guides/platform/backups), [API keys](https://supabase.com/docs/guides/api/api-keys),
[CLI db push](https://supabase.com/docs/reference/cli/supabase-db-push). Prices change: check again before paying.

| | Free | Pro |
|---|---|---|
| Price | $0 | from $25/month (includes $10/month compute credit, which covers one Micro project) |
| Projects | 2 active free projects (paused ones don't count) | extra projects from $10/month each (Micro compute) |
| Database size | 500 MB per project | 8 GB disk per project |
| Monthly active users | 50,000 | 100,000 (then $0.00325 each) |
| Egress | 5 GB | 250 GB (then $0.09/GB) |
| File storage | 1 GB | 100 GB |
| Pausing | **paused after 1 week of inactivity** | never |
| Automatic backups | **not included** (Supabase recommends regular `supabase db dump` exports) | daily, kept 7 days; restore from the dashboard |
| Point-in-time recovery | no | add-on, about $100/month for 7 days |
| Spend cap | — | on by default |

Other facts that shape the plan:

- **API keys:** new keys are *publishable* (`sb_publishable_…`, safe in the browser, acts as `anon` / `authenticated`)
  and *secret* (`sb_secret_…`, server only, bypasses RLS). The old `anon` and `service_role` keys are being deprecated
  in early 2027, so 5A uses the new keys from the start (the env names in `.env.example` change accordingly).
- **Migrations:** `supabase db push` (with the project linked) applies the files in `supabase/migrations` in order and
  records which ran; `--dry-run` shows what would run. This includes migration 0019, the approved tariffs.

## Costs (decision for the owner)

- **Option A, all free ($0):** development and production both on the Free plan. Risks: no automatic backups (we would
  export by hand or by a scheduled script), and production pauses after a week without use.
- **Option B (recommended once real people use it): development Free, production Pro, about $25/month.** Daily backups,
  no pausing. For 5A itself (only the owner and two test users), Option A is enough; move production to Pro before any
  real user's data is stored.

No other paid service is needed. No paid API is used.

## Small steps

Each step ends with its tests passing and a **stopping point**: the agent reports and waits for the owner before the
next step. All existing tests keep passing on the mock adapter throughout (it stays the default for development and the
E2E tests until step 9).

### Step 1. Development project and migrations
- Owner creates the **development** project (see "What you must do", items 1–4).
- Agent: `supabase link` to it, `supabase db push --dry-run`, then `supabase db push`; then reads back counts
  (24 tariff versions, 314 charges, 4 adjustments, 2 tax rules, 12 providers) and checks RLS is on for every table.
- Tests: `npm run db:verify` still passes locally (PGlite); a new read-only script `npm run db:check-remote` compares the
  remote project's tables, policies and grants with the same allowlist `verify-migrations.mjs` uses.
- **Stop:** report the counts and the check result.

### Step 2. Supabase adapter, read-only reference data
- `src/data/supabase/`: server client (`@supabase/ssr`), providers, tariff categories, tariffs. Row ↔ domain mapping,
  `numeric` stays a string. Types from `supabase gen types typescript`.
- Tests: the existing repository contract tests run against both adapters (Supabase ones only when a test project is
  configured; skipped in CI otherwise). Estimates from Supabase data equal estimates from `approved-tariffs.ts`.
- **Stop.**

### Step 3. Login
- Supabase Auth (email and password): sign in, sign up (invite-only during 5A: sign-ups off in the dashboard, the owner
  invites the test users), sign out, password reset by email, session refresh in `proxy.ts`.
- The demo one-click login exists only with the mock adapter.
- Tests: wrong password, expired session, signed-out redirect, password reset link (with Supabase's local email testing
  or the dashboard's email log).
- **Stop.**

### Step 4. User data on Supabase
- Connections, meters, readings, corrections, bills (no files), budgets, saved next reading dates, profiles. Postgres
  errors mapped to the app's error codes. `replace_meter` called as the database function.
- Reference numbers: encrypted and fingerprinted by the app before they reach Supabase (unchanged), see "Keys" below.
- Tests: the same service tests run on both adapters; E2E runs once against the development project.
- **Stop.**

### Step 5. Row Level Security with two real test users
- Two test accounts in the development project (`test-a`, `test-b`, created by the owner through invites).
- An automated test signs in as each user with the **publishable key only** and tries, for every table: read, insert,
  update, delete of the other user's rows; changing `user_id`; writing tariff tables; reading draft or withdrawn tariff
  rows. Every attempt must fail or return nothing. Also: an anonymous visitor reads nothing.
- Test passwords live only in `.env.local` (see below); the test is skipped when they are absent, so CI never needs them.
- **Stop:** report every check.

### Step 6. Account deletion and data export
- **Export:** "Download my data" in Settings: one JSON file with the user's profile, connections (reference numbers shown
  decrypted only to their owner), meters, readings, bills, budgets and saved dates. No tariff tables, no other user's data.
- **Deletion:** "Delete my account" with typed confirmation. Server-only code uses the **secret key** to delete the
  `auth.users` row; the existing `on delete cascade` removes everything else. Then the session ends.
- Tests: export contains only the user's rows; after deletion, nothing of the user remains (checked table by table) and
  the other test user's data is untouched.
- **Stop.**

### Step 7. Privacy notice
- A plain-language page (`/privacy`), linked from sign-up and Settings: what is stored, why, that reference numbers are
  encrypted, that bills are not uploaded in 5A, who can see data (only the user), how to export and delete, where the
  data is hosted (the Supabase region chosen in item 3). Draft for the owner to approve; not legal advice.
- **Stop:** owner reviews the text.

### Step 8. Production project, backups and a restore test
- Owner creates the **production** project (separate, own keys, own encryption keys). Agent pushes the same migrations.
- Backups: on Free, a documented `supabase db dump` export (schema and data) the owner runs weekly, kept off-site; on Pro,
  daily backups as well.
- **Restore test (on development, never production):** dump, create a scratch project, restore into it, run
  `db:check-remote` and count rows; then delete the scratch project. Recorded with the date and result.
- **Stop.**

### Step 9. Switch-over
- `DATA_ADAPTER=supabase` becomes the documented setting for real use; the mock adapter stays for development and CI.
- No migration of mock data: the mock database holds only demo data.
- Docs updated (`setup.md`, `security.md`, `database.md`, `architecture.md`).
- **Stop:** Phase 5A done; Phase 4 only after the owner says so.

## Keys and secrets

| Secret | Where it lives | Never |
|---|---|---|
| Supabase publishable key, URL | `.env.local` (development); `.env.production.local` (production, only on the owner's machine while there is no hosting) | — (public by design, still kept out of git) |
| Supabase secret key | same files, server-only code (`server-only` module), used only for account deletion and admin checks | in the browser, in a `NEXT_PUBLIC_` variable, in chat, in git |
| Database password | typed by the owner into the Supabase CLI prompt when linking (`supabase link`) | in any file in the repo, in chat |
| `REFERENCE_NUMBER_ENCRYPTION_KEYS`, `REFERENCE_NUMBER_HASH_KEYS` | `.env.local`; production gets **new** keys generated on the owner's machine (`npm run setup:env` style) into `.env.production.local` | shared between development and production; in chat; in git |
| Test user passwords (`test-a`, `test-b`) | `.env.local` | in chat, in git |

All five files are ignored by git (checked with `git check-ignore`): `.env.local`, `.env.development.local`,
`.env.production.local`, `supabase/.env`, `supabase/.temp/`. Only `.env.example` (placeholders) is committed.

**Encryption keys and the database:** reference numbers are encrypted by the app (AES-256-GCM) before they are sent, so
Supabase only stores ciphertext and a fingerprint. If the production encryption keys are lost, those numbers cannot be
read again: the owner keeps a copy of `.env.production.local`'s key lines in a password manager. Rotation follows
`docs/security.md`.

## What you must do yourself (beginner steps)

Never paste a password, key or secret into the chat. When a step says "put it in a file", open the file in VS Code,
paste it there, and save. The agent will only ever check that the value is present, never print it.

1. Go to <https://supabase.com>, click **Start your project**, and sign up (GitHub login or email).
2. Create an **organization** (name e.g. "BijliWise"), plan **Free**.
3. Create a project named **bijliwise-dev**. Choose a strong database password (save it in your password manager,
   not in a file). Region: the closest available to Pakistan (tell the agent which one you picked; it goes in the privacy
   notice).
4. In the project, open **Project Settings → API Keys**. Open `c:\Prob_SOL_1\.env.local` in VS Code and add three lines
   (the agent will tell you the exact names): the project URL, the **publishable** key and the **secret** key. Save.
   Tell the agent "keys added" — nothing more.
5. Install the Supabase CLI when the agent asks (it will give one command), then run `npx supabase login` and
   `npx supabase link --project-ref <your project id>` in the VS Code terminal. When it asks for the database password,
   type it there.
6. In **Authentication → Sign In / Providers**, turn **off** "Allow new users to sign up". Under **Authentication → Users**,
   invite two test emails you control (e.g. two addresses of your own). Set their passwords from the invite emails and put
   them in `.env.local` on the lines the agent names.
7. Read the privacy notice draft (step 7) and approve or correct it.
8. For production (step 8): repeat items 3–5 with a project named **bijliwise-prod**, using
   `c:\Prob_SOL_1\.env.production.local`. Run `npm run setup:env -- --production` (the agent adds this option) so new
   encryption keys are written straight into that file; copy those key lines into your password manager.
9. If you choose Option A (free): once a week run the backup command the agent gives you and keep the file somewhere
   other than this computer (e.g. an encrypted drive). If you choose Option B: upgrade the production organization to Pro
   in **Organization → Billing** (about $25/month) and keep the spend cap on.

## Decisions needed from the owner

1. **Cost:** Option A (free for both) or Option B (production on Pro, about $25/month) — and when.
2. **Region** for both projects.
3. **Sign-up during 5A:** invite-only (recommended) or open.
4. **Login methods:** email and password only (recommended for 5A), or also Google.
5. **Export format:** JSON only (recommended), or also CSV for readings and bills.
6. Confirm that bill file storage stays out of 5A (uploads switched off with the Supabase adapter).
