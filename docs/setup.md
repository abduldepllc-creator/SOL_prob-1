# BijliWise setup guide

## Requirements

- Node.js **22.12+** (the LTS line; developed on Node 24)
- npm 10+
- Git
- *Optional, for the database:* Docker Desktop and the Supabase CLI (local stack), or a
  free Supabase account (hosted project)

## 1. Run the app locally (mock data, no external services)

```bash
git clone https://github.com/abduldepllc-creator/SOL_prob-1.git bijliwise
cd bijliwise
npm install
npm run setup:env      # creates .env.local with random local secrets (never committed)
npm run dev
```

Open http://localhost:3000, choose **Sign in**, then **Continue with demo account**.

| Demo account | Password | Purpose |
|---|---|---|
| `demo@bijliwise.test` | `bijliwise-demo` | Primary demo household with two demo connections |
| `neighbour@bijliwise.test` | `bijliwise-demo` | Second user, to see that data is isolated |

Mock data is saved to `.data/mock-db.json` (gitignored). To start again from the demo seed:

```bash
npm run mock:reset     # then restart npm run dev
```

> If you skip `npm run setup:env`, the app still runs in development using built-in
> development-only keys and logs a warning. Production (`npm run build && npm start`)
> requires real secrets.

## 2. Checks

```bash
npm run lint           # ESLint
npm run typecheck      # next typegen + tsc --noEmit
npm test               # Vitest unit tests
npm run db:verify      # apply migrations + seed to PostgreSQL (PGlite) and test RLS
npx playwright install chromium   # once
npm run test:e2e       # Playwright end-to-end tests (starts its own dev server, in-memory data)
npm run build          # production build
```

`npm run check` runs lint, typecheck and unit tests together.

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

1. Create an account at https://supabase.com and create a new project. Save the database password.
2. Link the repository to the project and push the migrations:
   ```bash
   supabase login
   supabase link --project-ref <your-project-ref>
   supabase db push                 # applies supabase/migrations/* in order
   ```
3. Load the reference seed (providers, tariff categories):
   ```bash
   supabase db push --include-seed
   ```
   Alternatively, paste `supabase/seed.sql` into the SQL editor. It is idempotent.
4. In **Project Settings → API**, copy the project URL and the anon key into `.env.local`:
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key>
   SUPABASE_SERVICE_ROLE_KEY=<service role key>   # server-only, never NEXT_PUBLIC_
   ```
   Keep `DATA_ADAPTER=mock` until the Phase 5 adapter exists. Setting `supabase` now fails
   with a clear message.

Never create or alter tables manually in the dashboard. All schema changes go through new
migration files.

## Environment variables

See `.env.example` for the full list and descriptions. Only placeholders are committed.

| Variable | Used by | Notes |
|---|---|---|
| `DATA_ADAPTER` | server | `mock` (default). `supabase` arrives in Phase 5 |
| `MOCK_DB_PERSISTENCE` | server | `file` (default) or `memory` |
| `MOCK_DB_PATH` | server | default `.data/mock-db.json` |
| `SESSION_SECRET` | server | ≥ 32 characters; signs the demo session cookie |
| `REFERENCE_NUMBER_ENCRYPTION_KEY` | server | 32 bytes, base64 (AES-256-GCM) |
| `REFERENCE_NUMBER_HASH_KEY` | server | 32 bytes, base64 (HMAC fingerprint) |
| `NEXT_PUBLIC_SUPABASE_URL` / `_ANON_KEY` | Phase 5 | public by design |
| `SUPABASE_SERVICE_ROLE_KEY` | Phase 5, server-only | never exposed to the browser |

Changing `REFERENCE_NUMBER_*` keys makes previously stored mock reference numbers
undecryptable, and duplicate detection stops recognizing them. Run `npm run mock:reset` after rotating keys in development.
