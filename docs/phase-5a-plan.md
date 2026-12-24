# Phase 5A plan: real database and login (Supabase)

**Status: revision 3 (2026-12-24). On hold until Phase 4 is done (owner decision 7).** Step 1 will be done on the
owner's second computer, following [new-machine-setup.md](new-machine-setup.md). Nothing in 5A connects to Supabase from
the first computer. Its tooling (the Supabase CLI and the read-only checker) is ready on branch `phase-5a-step-1`.
Revision 1 was written after Phase 3 was merged (tag `phase-3-complete`). Revision 3 records decision 7: **Phase 4 on the
mock data first, then Phase 5A on the second computer, then Phase 5B**. This replaces the earlier order, "the real
database and login before Phase 4".

## Goal

Replace the local mock adapter with a real Supabase database and real login, with the same screens and the same rules:
every call checks the signed-in user, another user's record is "not found", tariff tables are read-only for users,
committed migrations are never edited.

**In 5A:** database, login, sign-out, password reset, Row Level Security tested with two real test users, encryption keys
for reference numbers, separate development and production projects, backup and a restore test, account deletion, data
export, a privacy notice, a custom email service.

**Out of 5A:** bill photo and PDF file storage (uploads are switched off with the Supabase adapter during 5A; they stay
on the mock adapter's local files), all Phase 4 features (bill change investigator, usage simulator, alerts), public
launch (no public sign-ups, no hosting for strangers), payments, automatic tariff scraping.

## Owner decisions (2026-12-24)

| # | Decision |
|---|---|
| 1 | **Cost:** Free plan now. Production moves to **Pro before real users join**. |
| 2 | **Region:** Southeast Asia (Singapore), `ap-southeast-1`, for both projects. |
| 3 | **Sign-up:** invite-only. |
| 4 | **Login:** email and password only. |
| 5 | **Export:** JSON and CSV. |
| 6 | **Bill uploads:** switched off with the real database during 5A. |
| 7 | **Order** (revision 3, replaces "real database and login before Phase 4"): Phase 4 on the mock data on this computer; then Phase 5A on the owner's second computer, after cloning the project; then Phase 5B. No Supabase project is created, linked or contacted from this computer. |

## Facts checked on Supabase's pages (2026-12-24)

Sources: [pricing](https://supabase.com/pricing), [free plan](https://supabase.com/docs/guides/platform/free-plan),
[billing](https://supabase.com/docs/guides/platform/billing-on-supabase),
[backups](https://supabase.com/docs/guides/platform/backups),
[backup and restore with the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore),
[custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [rate limits](https://supabase.com/docs/guides/auth/rate-limits),
[createUser](https://supabase.com/docs/reference/javascript/auth-admin-createuser),
[advisors](https://supabase.com/docs/guides/database/database-advisors), [API keys](https://supabase.com/docs/guides/api/api-keys),
[CLI db push](https://supabase.com/docs/reference/cli/supabase-db-push). Prices change: check again before paying.

| | Free | Pro |
|---|---|---|
| Price | $0 | from $25/month (includes $10/month compute credit, which covers one Micro project) |
| Projects | 2 free projects, counted **across all organizations** you own or administer (paused ones don't count) | extra projects from $10/month each (Micro compute) |
| Database size | 500 MB per project | 8 GB disk per project |
| Monthly active users | 50,000 | 100,000 (then $0.00325 each) |
| Pausing | **paused after 1 week of inactivity** | never |
| Automatic backups | **not included** (Supabase recommends regular `supabase db dump` exports) | daily, kept 7 days; restore from the dashboard |
| Spend cap | — | on by default |

**Organizations.** *"Different plans cannot be mixed within a single organization … To have projects on different plans,
you must create separate organizations."* Supabase bills each organization separately. So: organization
**BijliWise Dev** (Free) holds `bijliwise-dev`; organization **BijliWise Prod** holds `bijliwise-prod`, starts on Free,
and is upgraded to Pro on its own before real users join. Upgrading it never touches the development project.

**Email.** Supabase's built-in email service sends **2 emails per hour** (*"the same on every plan"*) and *"will refuse to
deliver messages to addresses that are not part of the project's team"*. Supabase *"urge[s] all customers to set up a
custom SMTP server"* for email/password accounts, invites and password resets. With custom SMTP set in the dashboard, the
limit becomes **30 emails per hour** (adjustable). A custom SMTP needs a host, port, user, password and a "From" address
(e.g. `no-reply@your-domain`). Supabase lists Resend, AWS SES, Postmark, Twilio SendGrid, ZeptoMail and Brevo
(non-exhaustive). A custom sending domain is recommended (with SPF, DKIM, DMARC) to avoid spam folders.

**Creating users without email.** The admin API `auth.admin.createUser({ email, password, email_confirm: true })`
creates a confirmed user and is *"only … called on a server"* with the secret key. (A dashboard "Add user" option exists
but its wording was not confirmed on a Supabase page, so the plan uses the admin call.)

**Other facts:** new API keys are *publishable* (`sb_publishable_…`, browser-safe) and *secret* (`sb_secret_…`, server
only, bypasses RLS); the old `anon` and `service_role` keys are being deprecated in early 2027. `supabase db push` applies
`supabase/migrations` in order to the linked project and records what ran (`--dry-run` shows the list). The Security
Advisor is in the dashboard (Advisors → Security) and in the CLI (`supabase db advisors`).

## Costs

- **Now (owner decision):** both projects on Free, $0.
- **Before real users:** production organization on Pro, about **$25/month** (one Micro project covered by the credit).
- **Email:** Resend's free plan allows 3,000 emails a month, 100 a day, 3 domains; *"You must add and verify at least one
  domain to send emails with Resend."* So a **domain you own** is needed (registration cost depends on the registrar and
  name; not checked here). Other providers have their own free tiers and rules (not checked).

## Changes in revision 2, step by step

| Step | What changed |
|---|---|
| 1 | Two organizations planned (Dev on Free now; Prod later). Region fixed to Singapore. The CLI and a database client are added as development tools. Verification against the real database spelled out (tables, RLS, anonymous access, approved-only tariffs, frozen rows, exact match with the local rows, Security Advisor). The database seed file is **not** pushed (reference data comes from migrations). |
| 2 | No change. |
| 3 | **Split.** 3a: custom email service set up and tested **before anyone is invited**. 3b: login (email and password only, invite-only, no Google). |
| 4 | Bill upload explicitly switched off with the Supabase adapter (owner decision 6). |
| 5 | The two test users are created **without sending email**, by a server-only script using the admin API (`email_confirm: true`), until 3a is done. |
| 6 | Export in **JSON and CSV** (owner decision 5). |
| 7 | Privacy notice names the region (Singapore). |
| 8 | Production in its **own organization**. Backups on Free: manual export with exact commands, and a **tested restore**. The restore test is planned around the 2-free-project limit. |
| 9 | Production upgraded to Pro before real users (owner decision 1). |

## Small steps

Each step ends with its tests passing and a **stopping point**: the agent reports and waits for the owner. All existing
tests keep passing on the mock adapter throughout (it stays the default for development and the E2E tests until step 9).

### Step 1. Development project and migrations (on the second computer, after Phase 4)
- Owner creates the account, the organization **BijliWise Dev** (Free) and the project **bijliwise-dev** in
  Singapore, on the second computer, following [new-machine-setup.md](new-machine-setup.md) parts 6 to 9. The migrations
  applied are all those in the repository at that time, including any added in Phase 4.
- Development tools added: the Supabase CLI (`supabase`, run with `npx supabase …`) and a PostgreSQL client (`pg`) for
  the read-only checks.
- Agent lists the migrations and confirms the linked project is the development one; then `db push --dry-run` and
  `db push`. If a migration fails on Supabase, stop, explain, propose a **new** migration (committed files are never
  edited).
- Checks on the real database (`npm run db:check-remote`, read-only, synthetic data only, rolled back): every expected
  table exists with RLS on; a visitor who is not logged in reads no user data; signed-in users read approved tariff rows
  only; approved rows cannot be changed; approved rows equal `src/data/reference/approved-tariffs.ts` exactly, by count
  and value; Security Advisor warnings listed one by one.
- The app keeps using the mock adapter.
- **Stop.**

### Step 2. Supabase adapter, read-only reference data
- `src/data/supabase/`: server client (`@supabase/ssr`), providers, tariff categories, tariffs. Row ↔ domain mapping,
  `numeric` stays a string. Types from `supabase gen types typescript`.
- Tests: the existing repository contract tests run against both adapters (Supabase ones only when a test project is
  configured; skipped in CI otherwise). Estimates from Supabase data equal estimates from `approved-tariffs.ts`.
- **Stop.**

### Step 3a. Custom email service (before anyone is invited)
- Owner chooses a provider (recommended: Resend, free up to 3,000 emails a month and 100 a day) and a domain they own.
- Owner adds the domain in the provider and the DNS records it shows (SPF, DKIM, and a DMARC record) at the domain's
  registrar; waits for "verified".
- Owner enters the SMTP host, port, user, password and From address in Supabase **Authentication → Emails → SMTP
  Settings** (typed into the dashboard only, never into a repo file or the chat).
- Test: a password-reset email to one of the owner's own addresses arrives, from the owner's domain, not in spam.
- **Stop.**

### Step 3b. Login
- Supabase Auth, email and password only: sign in, sign out, password reset by email, session refresh in `proxy.ts`.
  Sign-ups switched off; users are invited by the owner (only after 3a).
- The demo one-click login exists only with the mock adapter.
- Tests: wrong password, expired session, signed-out redirect, password reset.
- **Stop.**

### Step 4. User data on Supabase
- Connections, meters, readings, corrections, bills (**no files**: uploads switched off with this adapter), budgets, saved
  next reading dates, profiles. Postgres errors mapped to the app's error codes. `replace_meter` called as the database
  function.
- Reference numbers: encrypted and fingerprinted by the app before they reach Supabase (unchanged).
- Tests: the same service tests run on both adapters; E2E runs once against the development project.
- **Stop.**

### Step 5. Row Level Security with two real test users
- Two test users created **without email** by a server-only script (`auth.admin.createUser` with `email_confirm: true`,
  secret key from `.env.local`). Their passwords are generated by the script and written to `.env.local`, never shown.
- An automated test signs in as each user with the **publishable key only** and tries, for every table: read, insert,
  update, delete of the other user's rows; changing `user_id`; writing tariff tables; reading draft or withdrawn tariff
  rows. Every attempt must fail or return nothing. An anonymous visitor reads nothing.
- The test is skipped when the variables are absent, so CI never needs them.
- **Stop.**

### Step 6. Account deletion and data export
- **Export:** "Download my data" in Settings, as **JSON** (everything in one file) and **CSV** (one file per table, in a
  zip): profile, connections (reference numbers decrypted only for their owner), meters, readings, bills, budgets, saved
  dates. No tariff tables, no other user's data.
- **Deletion:** "Delete my account" with typed confirmation; server-only code deletes the `auth.users` row with the
  secret key; `on delete cascade` removes the rest; the session ends.
- Tests: export holds only the user's rows (both formats); after deletion nothing of the user remains, and the other
  test user's data is untouched.
- **Stop.**

### Step 7. Privacy notice
- Plain-language `/privacy`, linked from Settings and the invite flow: what is stored, why, reference numbers encrypted,
  no bill files in 5A, only the user sees their data, how to export and delete, hosted in **Singapore
  (ap-southeast-1)**. Draft for the owner; not legal advice.
- **Stop.**

### Step 8. Production project, backups and a restore test
- Owner creates organization **BijliWise Prod** (Free for now) and project **bijliwise-prod** in Singapore, with its
  own keys and **new** encryption keys. Agent pushes the same migrations and runs the same checks.
- **Backups while on Free (manual):** a script the owner runs weekly, writing three files outside the repository:
  ```sh
  npx supabase db dump --linked -f roles.sql --role-only
  npx supabase db dump --linked -f schema.sql
  npx supabase db dump --linked -f data.sql --use-copy --data-only
  ```
  Kept off this computer (e.g. an encrypted drive). These dumps **do not include** auth settings, API keys or storage
  files (Supabase's guide says so).
- **Restore test** (on development data, never production): restore the three files into an empty project with
  ```sh
  psql --single-transaction --variable ON_ERROR_STOP=1 --file roles.sql --file schema.sql \
       --command 'SET session_replication_role = replica' --file data.sql --dbname "<connection string>"
  ```
  then run `db:check-remote` against it and compare row counts. Because Free allows only **2 projects across all
  organizations**, the scratch project is created **before** `bijliwise-prod` (dev + scratch = 2) and deleted after the
  test. The date and result are recorded in `docs/database.md`.
- **Stop.**

### Step 9. Switch-over
- `DATA_ADAPTER=supabase` becomes the documented setting for real use; the mock adapter stays for development and CI.
- No migration of mock data (it is demo data only). Docs updated.
- Before any real user is invited: production organization upgraded to **Pro** (owner decision 1).
- **Stop:** Phase 5A done; Phase 5B (the parts kept out of 5A, such as bill file storage) only after the owner says so.

## Keys and secrets

| Secret | Where it lives | Never |
|---|---|---|
| Supabase project URL, publishable key | `.env.local` (development); `.env.production.local` (production) | in git |
| Supabase secret key | same files; read only by server-only code (account deletion, test users, checks) | in the browser, in a `NEXT_PUBLIC_` variable, in chat, in git |
| Database password | your password manager; typed into the CLI prompt (`supabase link`), and inside the connection string in `.env.local` (`SUPABASE_DEV_DB_URL`) for the read-only checks | in chat, in git, in any tracked file |
| `REFERENCE_NUMBER_ENCRYPTION_KEYS`, `REFERENCE_NUMBER_HASH_KEYS` | `.env.local`; production gets **new** keys in `.env.production.local`, with a copy in your password manager | shared between environments; in chat; in git |
| SMTP password (step 3a) | typed into the Supabase dashboard only | in any file, in chat |
| Test user passwords (step 5) | written to `.env.local` by the script | in chat, in git |

Checked with `git check-ignore`: `.env.local`, `.env.development.local`, `.env.production.local`, `supabase/.env` and
`supabase/.temp/` are ignored. Only `.env.example` (placeholders) is committed. The agent checks a value is present, never
prints it.

## What you must do yourself

Step 1 is written out for a beginner in [new-machine-setup.md](new-machine-setup.md). Later steps will be given one
action at a time. In short:

1. Step 1: create the Supabase account, organization **BijliWise Dev** (Free), project **bijliwise-dev** in Singapore;
   put the URL, keys and connection string into `.env.local`; log the CLI in and link it (typing the password only into
   the CLI prompt).
2. Step 3a: choose an email provider and a domain; add DNS records; enter SMTP settings in the Supabase dashboard.
3. Step 7: approve the privacy notice text.
4. Step 8: create organization **BijliWise Prod** and project **bijliwise-prod**; run the weekly backup.
5. Before real users: upgrade **BijliWise Prod** to Pro (about $25/month), spend cap on.

## Open questions for the owner

1. Email provider and domain for step 3a (Resend recommended; needs a domain you own).
