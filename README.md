# BijliWise

**Understand it. Predict it. Control it.**

BijliWise is a personal electricity intelligence platform for Pakistani households. It turns
electricity bills from monthly surprises into manageable, predictable household expenses.
Households track meter readings between bills, forecast the next bill before it arrives,
manage an electricity budget and understand why a bill changed.

> **Status: Phase 1 (Foundation).** The app runs entirely on local mock data with demo
> authentication. Figures on the dashboard marked **Illustrative** are examples, not real or
> official data.

## Quick start

```bash
npm install
npm run setup:env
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
