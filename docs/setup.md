# BijliWise setup guide

## Requirements

- Node.js **22.13+** (the LTS line; developed on Node 24). pdf.js 6 requires 22.13 or later.
- npm 10+
- Git
- *Optional, for the database:* Docker Desktop and the Supabase CLI (local stack), or a
  free Supabase account (hosted project)

## 1. Run the app locally (mock data, no external services)

```bash
git clone https://github.com/abduldepllc-creator/SOL_prob-1.git bijliwise
cd bijliwise
npm install            # also copies the OCR/PDF assets into public/vendor (see below)
npm run setup:env      # creates .env.local with random local secrets (never committed)
npm run dev
```

### Bill reading (OCR) assets

Bills are read in the browser with Tesseract.js (English) and pdf.js. Their worker, WASM and
language files are **served by this app** from `public/vendor/` (gitignored, about 17 MB),
never from a CDN. `scripts/copy-ocr-assets.mjs` copies them from `node_modules` at the
installed versions. It runs automatically on `npm install`, `npm run dev` and
`npm run build`; run `npm run ocr:assets` by hand if `public/vendor/` was deleted. If the
assets are missing, uploading still works and the app falls back to manual entry.

Uploaded files (mock adapter) are saved under `.data/uploads/` (gitignored) with random names.
Only use **synthetic or your own** bills locally, and never commit a real bill.

Open http://localhost:3000, choose **Sign in**, then **Continue with demo account**.

| Demo account | Password | Purpose |
|---|---|---|
| `demo@bijliwise.test` | `bijliwise-demo` | Primary demo household with two demo connections |
| `neighbour@bijliwise.test` | `bijliwise-demo` | Second user, to see that data is isolated |

Mock data is saved to `.data/mock-db.json` and uploads to `.data/uploads/` (both gitignored). To start again from the demo seed,
stop the dev server and run:

```bash
npm run mock:reset     # then start npm run dev again
```

The mock database is **single-process only**: run one dev server per data file. It must never be
used on Vercel or any other serverless host (see [database.md](database.md#mock-adapter)).

> If you skip `npm run setup:env`, the app still runs in development using built-in
> development-only keys and logs a warning. Those keys are **public** (they are derived from a
> fixed string in the source code), so they are only for local demo data. Production
> (`npm run build && npm start`) refuses to start without real secrets.

### Upgrading from a Phase 1 build (required for Phase 2)

Phase 2 changed the mock data format (version 3: readings, bills, documents, OCR metadata,
meter setting corrections). The server refuses an older file and leaves it untouched. Reset it
once, with the dev server stopped:

```bash
npm run mock:reset     # deletes .data/mock-db.json; fresh demo data (with readings and bills) is seeded on next start
```

Uploads from before the reset are no longer linked to anything; delete `.data/uploads/` too if
you want a clean start.

### Upgrading from the first Phase 1 build

The Phase 1 corrections changed the secret format (keyrings) and the mock data format (meters,
new ciphertext payload). Old local data is demo data only and cannot be migrated, so reset it:

```bash
# stop the dev server first
npm run setup:env -- --force   # backs up .env.local to .env.local.backup-<timestamp>, writes new keys
npm run mock:reset             # deletes .data/mock-db.json; fresh demo data is seeded on next start
```

Until you do this, the server refuses to start. It names the old `REFERENCE_NUMBER_ENCRYPTION_KEY`
variable, or reports the mock file as an unsupported format, and leaves the file untouched.

### Trying a production build locally

```bash
npm run build
ALLOW_MOCK_ADAPTER_IN_PRODUCTION=true npm start
```

Production refuses the mock adapter unless `ALLOW_MOCK_ADAPTER_IN_PRODUCTION=true`. Use the
override only on your own machine. **Never set it on a deployment.**

## 2. Checks

```bash
npm run lint           # ESLint
npm run typecheck      # next typegen + tsc --noEmit
npm test               # Vitest unit tests
npm run db:verify      # apply migrations + seed to PostgreSQL (PGlite) with Supabase default privileges; test RLS
npx playwright install chromium   # once
npm run test:e2e       # Playwright E2E, desktop and mobile Chromium (own dev server, in-memory data, synthetic bills)
npm run build          # production build
```

`npm run check` runs lint, typecheck and unit tests together. GitHub Actions
(`.github/workflows/ci.yml`) runs two jobs on every push and pull request: lint, typecheck, unit
tests, `db:verify` and the build; and the Playwright E2E suite on desktop and mobile Chromium.
The E2E job generates throwaway secrets on the runner (`npm run setup:env`) and uploads
traces only when a test fails. The test data is the demo seed plus synthetic documents.

## 3. Supabase database (optional in Phases 1–4)

The app does **not** connect to Supabase until Phase 5. You can still create the database
from the repository now.

### Option A: local Supabase stack (Docker)

```bash
npm install -g supabase          # or: npx supabase <command>
supabase start                   # starts Postgres, Auth, Storage locally
supabase db reset                # applies supabase/migrations/* then supabase/seed.sql
```

Studio runs at http://localhost:54323.

### Option B: hosted Supabase project

> For the real development project, follow [new-machine-setup.md](new-machine-setup.md) parts 6 to 9 instead. They
> include the checks and what to do if a migration fails. The steps below are the short version.

1. Create an account at https://supabase.com and create a new project. Save the database password.
2. Link the repository to the project and push the migrations:
   ```bash
   supabase login
   supabase link --project-ref <your-project-ref>
   supabase db push                 # applies supabase/migrations/* in order
   ```
3. Do **not** load the seed: the reference data (providers, tariff categories) comes from migration 0014.
   `supabase/seed.sql` is for the local Docker stack (`supabase db reset`).
4. In **Project Settings → API**, copy the project URL, the publishable key and the secret key into `.env.local`:
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable key, sb_publishable_...>
   SUPABASE_SECRET_KEY=<secret key, sb_secret_...>   # server-only, never NEXT_PUBLIC_
   ```
   Keep `DATA_ADAPTER=mock` until the Phase 5 adapter exists. Setting `supabase` now fails
   with a clear message.

Never create or alter tables manually in the dashboard. All schema changes go through new
migration files.

## Environment variables

See `.env.example` for the full list and descriptions. Only placeholders are committed.

| Variable | Used by | Notes |
|---|---|---|
| `DATA_ADAPTER` | server | `mock` (default). `supabase` arrives in Phase 5 and is refused until then |
| `ALLOW_MOCK_ADAPTER_IN_PRODUCTION` | server | `true` only for a local production-build test; **never on a deployment** |
| `MOCK_DB_PERSISTENCE` | server | `file` (default) or `memory` |
| `MOCK_DB_PATH` | server | default `.data/mock-db.json` |
| `MOCK_UPLOADS_DIR` | server | default `.data/uploads`; ignored in memory mode |
| `MISSING_READING_THRESHOLD_DAYS` | server | 1–90, default 10; gaps longer than this are flagged as missing data |
| `SESSION_SECRET` | server | ≥ 32 random characters; signs the demo session cookie |
| `REFERENCE_NUMBER_ENCRYPTION_KEYS` | server | keyring `kid:base64,...`; 32-byte keys (AES-256-GCM) |
| `REFERENCE_NUMBER_ENCRYPTION_ACTIVE_KEY_ID` | server | key id for new values (optional with one key) |
| `REFERENCE_NUMBER_HASH_KEYS` | server | keyring `kid:base64,...`; 32-byte keys (HMAC fingerprint) |
| `REFERENCE_NUMBER_HASH_ACTIVE_KEY_ID` | server | key id for new fingerprints (optional with one key) |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Phase 5 | public by design |
| `SUPABASE_SECRET_KEY` | Phase 5, server-only | never exposed to the browser |
| `SUPABASE_DEV_PROJECT_REF`, `SUPABASE_DEV_DB_URL` | `npm run db:check-remote` only | development project; the URL contains the database password |

All settings are validated when the server starts (`src/instrumentation.ts`). In production, an
invalid configuration stops the process before it serves any request. See
[security.md](security.md) for the exact rules and for key rotation.

**Every environment needs its own secrets.** Never copy development keys, your `.env.local`, or
the built-in fallback keys to CI, preview or production. Generate new ones there.

Replacing (rather than rotating) the `REFERENCE_NUMBER_*` keys makes previously stored mock
reference numbers undecryptable, and duplicate detection stops recognizing them. Run
`npm run mock:reset` afterwards in development.
