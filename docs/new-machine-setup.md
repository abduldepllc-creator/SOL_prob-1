# Setting up BijliWise on a new computer

This guide is for the owner's **second computer**, where the real Supabase database will be connected (Phase 5A, step 1).
It is written for a beginner. Do the parts in order. Every command is typed in a terminal opened **inside the project
folder** (on Windows: PowerShell, or Git Bash; both work).

> **What is tested and what is not.** Parts 1 to 4 (software, cloning, installing, running on the mock data, checks)
> were tested on 2026-12-24 in a fresh clone from GitHub, in a separate folder on the first computer. The results are in
> [Test record](#test-record). Parts 6 to 9
> (Supabase) are **NOT TESTED**: no real Supabase project exists yet. They follow Supabase's documentation, checked on
> 2026-12-24, but screen names and messages may differ. Every untested step is marked **⚠ UNTESTED**.

**Agreed order (owner decision 7, 2026-12-24):** Phase 4 is built on the mock data on the first computer, then Phase 5A
(this guide's Supabase part) is done on this second computer, then Phase 5B. The app keeps using the local mock data until
Phase 5A step 2 and later.

## Golden rules

- **Never paste a password, key or connection string into a chat**, an email, a screenshot, an issue or a commit. When a
  step needs one, this guide says exactly which file or prompt it goes into.
- Secrets go in only two places: your **password manager**, and the file **`.env.local`** in the project folder. Git
  ignores `.env.local` (Part 3 shows how to confirm it).
- Never edit a file in `supabase/migrations/`, and never change tables by hand in the Supabase dashboard.

## 1. Install the software

| Software | Version | How to check | Notes |
|---|---|---|---|
| Node.js | **22.13 or newer** (22 LTS or 24 LTS) | `node -v` | CI uses Node 22; the first computer uses 24.19.0. Install from https://nodejs.org (LTS). |
| npm | 10 or newer | `npm -v` | Comes with Node.js. |
| Git | any recent 2.x | `git --version` | https://git-scm.com. On Windows this also installs Git Bash. |
| A password manager | any | | For example Bitwarden or 1Password. You will save several secrets in it. |

Not needed: Docker, a global Supabase install, or PostgreSQL. The Supabase command-line tool comes with the project
(`supabase` 3.8.0, run as `npx supabase …`). The browser for the end-to-end tests is installed in Part 4.

## 2. Get the code

```bash
git clone https://github.com/abduldepllc-creator/SOL_prob-1.git bijliwise
cd bijliwise
npm ci
```

- `npm ci` installs the exact package versions in `package-lock.json`. It takes a few minutes and also copies the bill-reading
  (OCR) files into `public/vendor/`.
- If the work you need is still on a branch that is not merged yet, switch to it after cloning, for example
  `git switch phase-5a-step-1`, then run `npm ci` again.

## 3. What git does NOT copy

Cloning copies the code, the migrations and the docs. It does **not** copy any of the following. That is on purpose.

| Not copied | What it is | On the new computer |
|---|---|---|
| `.env.local` | Your settings and secrets (session secret, encryption keys, later the Supabase keys) | Create a new one (Part 4). **Do not copy the old computer's file.** |
| `.env.local.backup-*` | Backups made by `npm run setup:env -- --force` | Not needed. |
| Encryption and session keys | Inside `.env.local` | New keys are made for this computer. |
| `.data/` | The local mock database (`mock-db.json`) and mock uploads | Fresh demo data is created on first start. Demo data only; nothing to move. |
| `public/vendor/` | Bill-reading (OCR/PDF) files | Copied automatically by `npm ci`. |
| `node_modules/`, `.next/`, `test-results/` | Installed packages and build output | Made by `npm ci` / `npm run build` / the tests. |
| `supabase/.temp/` | Which Supabase project the CLI is linked to | Made by `npx supabase link` (Part 7). |
| Supabase CLI login | Your Supabase access token, stored in your user profile | Made by `npx supabase login` (Part 7). |

To confirm git ignores your secrets file, run:

```bash
git check-ignore -v .env.local
```

It must print a line that ends in `.env.local` (the rule `.env*` in `.gitignore`). **If it prints nothing, stop**: do not
put any secret in the file, and ask for help.

## 4. Run the app on the mock data (tested)

```bash
npm run setup:env      # creates .env.local from .env.example, with new random keys for THIS computer
npm run dev
```

Open http://localhost:3000, choose **Sign in**, then **Continue with demo account**. The demo accounts are
`demo@bijliwise.test` and `neighbour@bijliwise.test` (password `bijliwise-demo`; demo only, not a secret). Stop the server
with `Ctrl+C`.

Then run the checks. They should all pass before you touch Supabase:

```bash
npm run lint
npm run typecheck
npm test                          # unit tests
npm run db:verify                 # applies every migration to an empty local test database (no Supabase needed)
npx playwright install chromium   # once, for the end-to-end tests
npm run test:e2e                  # end-to-end tests on desktop and phone sizes
npm run build
```

`npm run mock:reset` (with the server stopped) deletes the mock data; fresh demo data is created on the next start.

## 5. The environment file

`.env.local` is made from `.env.example`, which holds variable **names and explanations only**, never real values. Read
the comments in `.env.example`; in short:

| Variable | What it is | Where the value comes from | Secret? |
|---|---|---|---|
| `DATA_ADAPTER` | Which data store the app uses | Keep `mock` until Phase 5A step 2 | no |
| `MOCK_DB_PERSISTENCE`, `MOCK_DB_PATH`, `MOCK_UPLOADS_DIR` | Where the mock data lives | Defaults are fine | no |
| `MOCK_TARIFF_DATA` | `approved` (real approved rates, default) or `synthetic` (test rates) | Default is fine | no |
| `MISSING_READING_THRESHOLD_DAYS` | Days without a reading before a gap is shown | Default 10 | no |
| `SESSION_SECRET` | Signs the demo sign-in cookie (mock only) | `npm run setup:env` | **yes** |
| `REFERENCE_NUMBER_ENCRYPTION_KEYS`, `…_ACTIVE_KEY_ID` | Encrypts consumer reference numbers | `npm run setup:env` (see Part 10) | **yes** |
| `REFERENCE_NUMBER_HASH_KEYS`, `…_ACTIVE_KEY_ID` | Fingerprints reference numbers to spot duplicates | `npm run setup:env` (see Part 10) | **yes** |
| `NEXT_PUBLIC_SUPABASE_URL` | The development project's address, `https://<ref>.supabase.co` | Supabase dashboard (Part 6) | no |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe key, starts `sb_publishable_` | Supabase dashboard (Part 6) | not secret, but keep it out of git |
| `SUPABASE_SECRET_KEY` | Server-only key, starts `sb_secret_`; it bypasses all security rules | Supabase dashboard (Part 6) | **yes, the most sensitive** |
| `SUPABASE_DEV_PROJECT_REF` | The development project's id (the `<ref>` in its address) | Supabase dashboard (Part 6) | no |
| `SUPABASE_DEV_DB_URL` | The "Session pooler" connection string, **with your database password in it** | Supabase dashboard (Part 6) | **yes** |

The app does not read the Supabase variables yet. Only `npm run db:check-remote` reads the last two.

## 6. Create the Supabase account and development project ⚠ UNTESTED

1. Go to https://supabase.com, click **Start your project** and sign up (GitHub or email). Confirm your email if asked.
2. Create an **organization** named **BijliWise Dev**, plan **Free**. (Production will get its own organization later,
   because Free and Pro projects cannot share one.)
3. In that organization, create a **project**:
   - Name: **bijliwise-dev**
   - Region: **Southeast Asia (Singapore)** (`ap-southeast-1`)
   - Database password: click **Generate a password**, then **save it in your password manager right away** (entry name
     "BijliWise dev database password"). Do not write it anywhere else.
4. Wait until the project says it is ready (a few minutes).
5. Fill in `.env.local` (open it in a text editor; it is ignored by git, see Part 3). Replace the placeholder lines:
   - `SUPABASE_DEV_PROJECT_REF`: the project id. It is the part after `/project/` in the dashboard address, and is also
     shown under **Project Settings → General**.
   - `NEXT_PUBLIC_SUPABASE_URL`: `https://<that id>.supabase.co`.
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`: **Project Settings → API Keys**. Copy each key
     straight from the dashboard into the file.
   - `SUPABASE_DEV_DB_URL`: click **Connect** at the top of the dashboard, choose **Session pooler**, and copy that
     connection string. Replace `[YOUR-PASSWORD]` in it with your database password (from the password manager). Use the
     **Session pooler** string, not "Direct connection": the direct one needs IPv6, which many home networks lack.
   - Leave `DATA_ADAPTER=mock`.
6. Save the file. Do not commit it; `git status` must not list it.

## 7. Link the project and apply the migrations ⚠ UNTESTED

1. Log the command-line tool in (a browser window opens; approve it):
   ```bash
   npx supabase login
   ```
2. Link this folder to the **development** project. When it asks for the database password, type or paste it **into
   that prompt only** (nothing shows while you type):
   ```bash
   npx supabase link --project-ref <your dev project id>
   ```
3. Confirm it is linked to the development project. This prints the linked id; it must equal `SUPABASE_DEV_PROJECT_REF`:
   ```bash
   # PowerShell:
   Get-Content supabase/.temp/project-ref
   # Git Bash:
   cat supabase/.temp/project-ref
   ```
4. List the migrations. The **Local** column shows every file in `supabase/migrations/` (20 at the end of Phase 3, more
   after Phase 4); the **Remote** column should be empty on a new project:
   ```bash
   npx supabase migration list
   ```
   If it asks for the database password, type it into the prompt again.
5. Preview, without changing anything. It must list the same migrations, in date order, and nothing else:
   ```bash
   npx supabase db push --dry-run
   ```
6. Apply them. Answer `Y` when asked. Do **not** add `--include-seed`: the reference data (providers and tariff categories)
   comes from the migrations, and `supabase/seed.sql` is for the local Docker stack only.
   ```bash
   npx supabase db push
   ```
7. List again. Every migration must now show the same version in both **Local** and **Remote**:
   ```bash
   npx supabase migration list
   ```

## 8. If a migration fails ⚠ UNTESTED

`db push` stops at the first migration that fails. The ones before it stay applied.

1. **Stop.** Do not run `db push` again, and do not try to fix anything in the dashboard or its SQL editor.
2. **Never edit a committed migration file**, not even to fix a typo. Committed migrations are frozen: the unit tests
   check their fingerprints, and the database records which ones ran.
3. Copy the error message and the output of `npx supabase migration list`. Before you share them, check they contain no
   password or connection string (they normally do not).
4. Bring them to the next development session. The fix is always a **new** migration file with a later date, written and
   tested locally with `npm run db:verify` first, then pushed with `npx supabase db push`.
5. The development project holds no real data, so if it is left half-done it can be reset later. Do that only with
   guidance; never on production.

## 9. Check the real database ⚠ UNTESTED

1. Run the read-only checker. It refuses to run unless the CLI is linked to the project in `SUPABASE_DEV_PROJECT_REF`, and
   everything it does is undone at the end (one transaction, rolled back). It never prints your connection string.
   ```bash
   npm run db:check-remote
   ```
   Expected: **7 passed**. It checks that:
   - every expected table exists, with Row Level Security on;
   - every migration was applied, in order;
   - a visitor who is not signed in cannot read any user data;
   - signed-in users see approved tariff rows only and cannot change them;
   - approved rows stay frozen;
   - the approved tariff rows match the app's local ones exactly, by count and value;
   - no user data exists.

   If it says **"Not configured, nothing was checked"**, a value in `.env.local` or the link is missing; the message says
   which.
2. Open the **Security Advisor**: in the dashboard, **Advisors → Security Advisor**. Write down **every** warning (its
   name and the table or setting it names). Do not change settings to make them go away; bring the list to the next session.
3. Share only: the `migration list` output, the checker's summary, and the advisor's warning names. Never `.env.local`.

## 10. Encryption keys: create once, keep safe

Consumer reference numbers are encrypted before they are stored (AES-256-GCM) and fingerprinted to spot duplicates
(HMAC-SHA256). The keys are `REFERENCE_NUMBER_ENCRYPTION_KEYS` and `REFERENCE_NUMBER_HASH_KEYS` in `.env.local`. They
are **never stored in the database**, so Supabase and its backups only ever hold scrambled values.

- **Mock data on this computer:** `npm run setup:env` already made keys for this computer. Demo data only; no extra care
  needed.
- **Each real environment (the development project once the app uses it, and later production) gets its own keys**,
  created **once**:
  1. Run `npm run setup:env` on a fresh clone (or `npm run setup:env -- --force`, which first backs up the old file).
  2. Open `.env.local` and copy the four `REFERENCE_NUMBER_…` lines into a secure note in your password manager, named
     for example "BijliWise dev – app keys" (production: "BijliWise prod – app keys").
  3. From then on, never regenerate them for that environment. Never reuse development keys in production.
- **If the keys are lost:**
  - Every stored reference number becomes **permanently unreadable**. Nobody can recover them: not you, not Supabase, not
    a backup (backups hold only the scrambled values).
  - Duplicate detection stops recognizing numbers already saved.
  - Everything else (bills, readings, budgets) is not affected.
  - Recovery means new keys, and users entering their reference numbers again. A tool to clear the unreadable values is not
    built yet; it is planned before real users join.
  - On the mock data, recovery is simply `npm run setup:env -- --force` then `npm run mock:reset`.
- **Never** put the keys in chat, email, git or a screenshot, and never print them in a terminal you share.
- Rotating keys (adding a new one while keeping the old one) is described in [security.md](security.md#key-rotation-procedure).

## 11. What may behave differently on real Supabase

`npm run db:verify` applies every migration to an empty PostgreSQL database (PGlite) with a stand-in for Supabase's
`auth` and `storage` schemas and its default permissions. That is close to Supabase, but not the same. Things that are
known to differ, or could not be tested without a real project:

| Area | Local test database | Real Supabase | Risk |
|---|---|---|---|
| `auth.users` | A small stand-in table (id, email, metadata) | Supabase's full table, managed by Supabase Auth | Low. Migration 0002 adds a trigger on it that creates a profile; this is Supabase's documented pattern, but it runs only when a user is created (step 5). |
| `storage` schema | A stand-in bucket table and objects table | Supabase Storage, owned by Supabase | Medium. Migration 0012 inserts the private bucket and creates two policies on `storage.objects`. Supabase documents creating such policies in SQL, but real file size and type limits are only enforced by the Storage API, which nothing tests yet (uploads stay off in 5A). |
| Who runs the migrations | A superuser | Supabase's `postgres` role, which is **not** a full superuser | Low. The migrations create no roles and change no ownership; extensions are created with `if not exists`. |
| Extensions | `pgcrypto` and `btree_gist`, loaded by the test | Usually already installed in the `extensions` schema | Low: `create extension if not exists … with schema extensions`. |
| Default permissions | Emulated: new tables are granted to `anon` and `authenticated`, as Supabase does | Supabase's real defaults, which Supabase may change | Low. Every table revokes them and grants only what it needs, in the same file. |
| Migration history | Not recorded | Recorded in `supabase_migrations.schema_migrations` by `db push` | None; the checker compares it with the files. |
| Seed file | Applied (twice) | Not pushed | None: the same reference rows come from migration 0014. |
| Time zone | Explicit `Asia/Karachi` in the SQL | Database default is UTC | None found: every date rule converts explicitly. |
| Security Advisor | Not available | Dashboard advisor | Unknown until run. Settings such as leaked-password protection, email confirmation and session length are Auth settings, not migrations, and are decided in step 3. |
| Connection | In-process | Session pooler over the internet, TLS | The checker accepts Supabase's certificate without verifying its chain (`rejectUnauthorized: false`); acceptable for a read-only check of development data only. |
| Free plan pausing | — | The project pauses after 1 week without activity | Restore it from the dashboard; nothing is lost. |

## Test record

**2026-12-24, first computer, fresh clone from GitHub into an empty separate folder** (branch `phase-5a-step-1`, commit
`dd60985`; Windows 10, Node 24.19.0, npm 11.17.0, Git Bash). Supabase was not contacted.

| Step (guide part) | Result |
|---|---|
| Clone, `git switch phase-5a-step-1` (2) | OK. The clone had no `.env.local`, `.data/`, `node_modules/` or `public/vendor/`, as Part 3 says. |
| `npm ci` (2) | OK in about 75 seconds, 0 vulnerabilities; the OCR files were copied into `public/vendor/`. npm 11 prints an "allow-scripts" warning about `tesseract.js`'s optional postinstall script. It is harmless; ignore it. |
| `git check-ignore -v .env.local` (3) | OK: `.gitignore:31:.env*  .env.local`. |
| `npm run setup:env` (4) | OK: "Created .env.local with new private local secrets". `git status` stayed clean. |
| `npx supabase --version` | `3.8.0`. It runs offline and does not contact Supabase. |
| `npm run dev`, open the sign-in page (4) | OK: the page loaded with "Continue with demo account"; fresh demo data was created in `.data/`. |
| `npm run mock:reset` (4) | OK. |
| `npm run lint`, `npm run typecheck` (4) | OK. |
| `npm test` (4) | 463 of 463 passed. |
| `npm run db:verify` (4) | All 20 migrations applied in order to an empty database; 298 checks passed, 0 failed. |
| `npx playwright install chromium`, `npm run test:e2e` (4) | 31 of 31 passed (desktop and phone). |
| `npm run build` (4) | OK. |
| Parts 6 to 9 (Supabase) | **Not tested**: no Supabase project exists, and none is contacted from the first computer (decision 7). |
