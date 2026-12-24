# BijliWise

**Understand it. Predict it. Control it.**

BijliWise is a personal electricity intelligence platform for Pakistani households. It turns
electricity bills from monthly surprises into manageable, predictable household expenses.
Households track meter readings between bills, forecast the next bill before it arrives,
manage an electricity budget and understand why a bill changed.

> **Status: Phase 3 complete; Phase 4A (bill investigator) and Phase 4B (usage simulator) merged; Phase 4C (in-app alerts) in review.** The app runs
> entirely on local mock data with demo authentication. Demo connections, readings and bills are
> labelled "(Demo)"; every calculated amount is labelled **Estimated**.
>
> **Order from here (owner decision 7):** Phase 4 on the mock data
> ([plan](docs/phase-4-plan.md)), then Phase 5A, the real Supabase database and login, on a
> second computer ([plan](docs/phase-5a-plan.md), [new-computer guide](docs/new-machine-setup.md)),
> then Phase 5B.

## Quick start

```bash
npm install
npm run setup:env
npm run mock:reset     # only if you ran an earlier phase on this machine
npm run dev
```

Open http://localhost:3000 → **Sign in** → **Continue with demo account**
(`demo@bijliwise.test` / `bijliwise-demo`).

## What's in Phase 1

- Branded, responsive app shell: desktop sidebar, mobile navigation and a user menu
- Mock authentication behind an `AuthRepository` abstraction, with a one-click demo login and sign out
- Dashboard: real connection counts and activity, plus clearly labelled illustrative consumption and bill figures
- Electricity connections: create, view, edit, activate/deactivate and delete, with Zod validation, encrypted and masked reference numbers, and per-user isolation
- Profile settings
- Repository pattern with a JSON-file mock adapter (single process; in-memory mode for tests)
- Connections with meters over time (one active meter; time-of-use is a meter property)
- Supabase config, 6 sequential migrations with RLS enabled at table creation, and a reference seed (10 providers, no tariff rates)
- Startup validation of configuration and secrets; reference numbers encrypted with a rotatable keyring
- Vitest unit tests, a PostgreSQL migration and RLS verifier, and Playwright E2E tests

## What's in Phase 2

- Meter readings: one value per register (total, or peak and off-peak), optional camera photo and notes; append-only history with corrections that keep the original; lower-than-previous values offer typo, meter replaced, rollover or save as unconfirmed; unusual jumps flagged
- Meter replacement (closing and opening readings, saved together) and a recorded correction of a wrongly entered metering mode or multiplier; settings are locked once readings exist
- Exact usage calculations (multiplier, TOU registers, never across meters, gaps shown as missing data) and a per-connection timeline with daily, weekly and monthly charts plus a table view
- Bills: list with filters, detail, manual entry, edit and delete; one bill per connection and month; charges as signed line items; neutral warnings when values don't add up
- Bill upload (JPG, PNG, WebP, PDF up to 10 MB) read in the browser: PDF text first, then OCR (Tesseract.js, self-hosted); review beside the document; provenance per field; masked reference-number check; manual fallback that keeps the file
- Private file storage behind authenticated, owner-only routes; file type checked by content; photo location data removed
- 6 new migrations (readings, bills, documents, OCR metadata, setting corrections, storage bucket) with RLS, plus extended database checks and E2E tests on desktop and mobile

## Documentation

- [docs/setup.md](docs/setup.md): install, run, test, and create the database
- [docs/architecture.md](docs/architecture.md): layers, folders and key decisions
- [docs/database.md](docs/database.md): schema, RLS, migrations and the mock adapter
- [docs/security.md](docs/security.md): secrets, reference-number encryption and key rotation
- [docs/known-issues.md](docs/known-issues.md): deferred audit items and what needs a real Supabase project

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and serve |
| `npm run check` | Lint, typecheck and unit tests |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Playwright end-to-end tests |
| `npm run db:verify` | Apply migrations and seed to PostgreSQL (PGlite) and test RLS |
| `npm run setup:env` | Create `.env.local` with local secrets |
| `npm run mock:reset` | Reset local demo data |

## Tech

Next.js 16 (App Router, Cache Components) · React 19 · TypeScript (strict) · Tailwind CSS 4 ·
shadcn/ui (Radix) · Zod · Recharts · Vitest · Playwright · Supabase (from Phase 5)

BijliWise is independent and not affiliated with any electricity provider.
