# BijliWise

**Understand it. Predict it. Control it.**

BijliWise is a personal electricity assistant for Pakistani households. It turns the monthly electricity bill from a
surprise into something you can follow, predict and plan for. A household records its meter readings between bills,
keeps its bills in one place, sees the units and the estimated charges before the bill arrives, sets a unit budget, finds
out why a bill changed, tries "what if" changes to its appliances, and gets calm in-app reminders when something needs a
look.

BijliWise is independent and not affiliated with any electricity provider, NEPRA or the Government of Pakistan.

---

## Contents

- [Project status](#project-status)
- [What the app does](#what-the-app-does)
- [Principles](#principles)
- [Quick start](#quick-start)
- [Demo accounts and demo data](#demo-accounts-and-demo-data)
- [Configuration](#configuration)
- [Scripts](#scripts)
- [Testing](#testing)
- [Database (Supabase)](#database-supabase)
- [Architecture](#architecture)
- [Project structure](#project-structure)
- [Tariffs and official sources](#tariffs-and-official-sources)
- [Security and privacy](#security-and-privacy)
- [Roadmap](#roadmap)
- [Documentation](#documentation)
- [Contributing rules](#contributing-rules)
- [Tech stack](#tech-stack)

---

## Project status

> **Phase 4 is complete** (tag `phase-4-complete`). Phases 1–4 are merged into `main`.
> The app runs **entirely on local mock data with demo sign-in**. No real database, login provider or hosted service
> is connected yet. Demo connections, readings and bills are labelled "(Demo)", and every calculated amount is
> labelled **Estimated**.
>
> **Next: Phase 5A**, the real Supabase database and login. It needs Docker (for a local Supabase stack) or the
> owner's second computer; see [docs/phase-5a-plan.md](docs/phase-5a-plan.md) and
> [docs/new-machine-setup.md](docs/new-machine-setup.md).

| Phase | What it delivered | State |
|---|---|---|
| 1 | App shell, mock sign-in, connections, profile, repository pattern, first migrations with Row Level Security | Merged |
| 2 | Meter readings, meter replacement, usage timeline, bills, bill upload and reading (OCR), private file storage | Merged |
| 3 | Tariffs from official sources, bill estimate, forecast, unit budget | Merged (PR 1) |
| 4A | Bill investigator | Merged (PR 3) |
| 4B | Usage simulator | Merged (PR 4) |
| 4C | In-app alerts | Merged (PR 5) |
| 5A | Real database and login on Supabase | Planned |
| 5B | Bill files on Supabase Storage, hosting | Planned |

---

## What the app does

### Connections and meters
- Add each electricity connection (home, shop, parents' house): provider, tariff category, sanctioned load, phase,
  residential status (protected, unprotected, lifeline), prepaid and net-metering flags.
- The consumer reference number is **encrypted** in the app; only the last 4 characters are ever shown.
- A connection has meters over time, with one active meter. The meter holds the metering mode (standard, or
  time-of-use with peak and off-peak registers) and its multiplier.
- Meter replacement (closing and opening readings saved together) and a recorded correction of a wrongly entered
  setting. Settings lock once readings exist, so history is never silently re-priced.

### Meter readings and usage
- Record a reading per register, with an optional photo and notes.
- Readings are **append-only**: a correction is a new reading that keeps the original in the history.
- A value lower than the last one offers clear choices (typo, meter replaced, rollover, save as unconfirmed); unusual
  jumps are flagged.
- Usage is **calculated, never stored**: units between readings of the same meter, times the multiplier. It is spread
  evenly over the days in between, and days with no reading are shown as missing data, never as zero.
- Timeline per connection with daily, weekly and monthly charts and a table view.

### Bills
- List with filters, bill page, manual entry, edit and delete; one bill per connection and month.
- **Upload a bill** (JPG, PNG, WebP or PDF, up to 10 MB). It is read **in the browser**: the PDF text first, then OCR
  (Tesseract.js, self-hosted). You review the values beside the document before saving. Each field records where it
  came from (read, corrected or typed).
- Neutral warnings when values don't add up. Saving is never blocked, and the wording never says the provider made a
  mistake.
- Files are stored privately and served only to their owner. The file type is checked by content, and photo location
  data is removed.

### Bill estimate and tariffs
- `/tariffs` lists the approved residential rates with their official sources.
- The estimate screen prices the units used so far this cycle under the approved tariff: "Estimated charges before
  taxes", with a visible **Not included** list. It never says "your bill".
- It **refuses rather than guesses**: no confirmed status, prepaid, net metering, no approved tariff, a period not
  covered, and so on each get their own explanation and next step.
- A period under two tariff versions gets one estimate per version, never a blend.

### Forecast and unit budget
- **Forecast**: low, likely and high units for the whole billing cycle, from your own readings and bills. Each figure
  is priced separately, because crossing a slab limit can change the total sharply.
- Neutral notes near a slab limit, the 200-unit protected limit or the 100-unit lifeline limit.
- Confidence (high, medium, low) is shown with its reason. The method and a backtest on synthetic households are in
  [docs/forecast.md](docs/forecast.md).
- **Unit budget**: units per billing cycle, with used so far, left, the daily units to stay within it, and the
  forecast against it. Units only: rupee budgets stay off until every charge on a bill can be confirmed.

### Bill investigator (Phase 4A)
- Compares a bill with earlier bills and your own readings: units, billing days, units per day, amounts.
- Splits the change in rupees into its parts (units, rates, fixed charges, adjustments, taxes) to the paisa, and
  explains possible reasons.
- Differences are **"worth checking"**, never proof of overbilling. For example: a starting reading that differs
  from the previous bill, or your own reading on the same date differing by more than 5 units.

### Usage simulator (Phase 4B)
- "What if" for one appliance at a time: quantity, watts (typed from the label), hours a day and days.
- Shows the units and the estimated bill before and after, any slab or status change, and what is not included.
- Time-of-use homes enter peak and off-peak hours separately, with the provider's published peak hours shown for
  information only.

### In-app alerts (Phase 4C)
Worked out **each time a page opens**, from your own data. No email, SMS or background job.

| Alert | When it shows |
|---|---|
| Bill due | The newest bill is due within 3 days, or its due date has passed (hidden 14 days after it). The app does not record payments, so it says "the due date has passed", never "unpaid". |
| Meter reading expected | The next reading date (confirmed, or suggested from past bills) is within 3 days. |
| Use higher than the last bill | Expected units a day are 20% or more above the last bill's, compared per day. |
| Near or past a limit | Within 10% below a slab limit, the 200-unit protected limit or the lifeline limit, or past it. |
| Unit budget | Likely to be exceeded, or exceeded. |
| Forecast changed | By 10% and 20 units since a week ago, or into another slab; at most once a week. |

- One alert per event. A dismissed alert comes back **once**, only if it gets worse. A new cycle or bill starts fresh.
- Alerts are grouped by connection, with a count on the menu, a line on the dashboard and a clear empty state.
- Each alert says what happened, why it matters and one next step. Low-confidence forecasts say so.
- All limits are in [src/config/owner-settings.ts](src/config/owner-settings.ts).

### Dashboard
Connections, daily average, 30-day trend, the forecast card, weekly usage chart, "Needs attention" (alerts, overdue
readings, unusual periods), setup checklist and recent activity.

---

## Principles

- **Estimated, never "your bill".** Every rupee figure is labelled Estimated and lists what is not included.
- **Refuse rather than guess.** Missing or unconfirmed data gives a clear explanation, not a made-up number.
- **Official sources only** for tariffs: NEPRA determinations, government SRO notifications, and published DISCO or
  K-Electric schedules. No rate is invented or filled in from memory.
- **Calm, neutral words.** No blame, no guaranteed savings, and a bill is never called wrong.
- **Your data is yours.** Every call checks the signed-in user, and another user's record is "not found".
- **Pakistan time.** All dates and day limits use Asia/Karachi.
- **Every screen size.** Phone first, and tested from a 320 px phone to a 2560 px monitor. Content widens on large
  monitors (up to 1536 px, and 1760 px from 2200 px screens), and two-column pages stack below 1280 px.

---

## Quick start

Requirements: **Node.js 22.13 or later** (developed on Node 24), npm 10+, Git.

```bash
git clone https://github.com/abduldepllc-creator/SOL_prob-1.git bijliwise
cd bijliwise
npm install            # also copies the OCR and PDF assets into public/vendor
npm run setup:env      # creates .env.local with random local secrets (git-ignored)
npm run dev
```

Open http://localhost:3000, choose **Sign in**, then **Continue with demo account**.

**Upgrading an existing checkout:** if you ran an earlier phase on this machine, stop the dev server and run
`npm run mock:reset` once. The mock data format is now **version 7** (alert dismissals), and the server refuses an
older file rather than overwrite it.

The full setup guide is in [docs/setup.md](docs/setup.md).

---

## Demo accounts and demo data

| Account | Password | Purpose |
|---|---|---|
| `demo@bijliwise.test` | `bijliwise-demo` | Main demo household: "Home (Demo)" and "Parents' house (Demo)" (time-of-use) |
| `neighbour@bijliwise.test` | `bijliwise-demo` | A second user, to see that data is kept apart |

- The demo data is **synthetic**. Its dates are relative to today, so it always looks current.
- It covers several months of readings and bills, a time-of-use meter, a meter replacement, a corrected typo, a gap
  and an unusual week. Demo bill amounts are fixed example numbers, not calculated from a tariff.
- Data is saved to `.data/mock-db.json` and uploads to `.data/uploads/` (both git-ignored). `npm run mock:reset`
  starts again from the demo seed.
- The mock database is **single-process only** and is refused in production. It must never run on Vercel or any
  other serverless host.
- Use only synthetic bills or your own bills locally, and never commit a real bill.

---

## Configuration

Settings live in `.env.local`, created by `npm run setup:env` and **never committed** (git ignores `.env*` except
`.env.example`). [.env.example](.env.example) lists every setting with placeholders.

| Setting | Meaning |
|---|---|
| `DATA_ADAPTER` | `mock` (default, Phases 1–4) or `supabase` (from Phase 5) |
| `MOCK_DB_PERSISTENCE` | `file` (saved to `MOCK_DB_PATH`) or `memory` (lost on restart; the app shows a notice) |
| `MOCK_DB_PATH`, `MOCK_UPLOADS_DIR` | Where mock data and uploads are kept |
| `MOCK_TARIFF_DATA` | `approved` (owner-approved real rates, default) or `synthetic` (made-up test rates, shown with a "SYNTHETIC" banner) |
| `MISSING_READING_THRESHOLD_DAYS` | Days without a reading before the timeline marks a gap (1–90) |
| `SESSION_SECRET` | Signs the demo session cookie |
| `REFERENCE_NUMBER_ENCRYPTION_KEYS` / `_HASH_KEYS` | Keyrings for encrypting and fingerprinting reference numbers (rotatable) |
| `NEXT_PUBLIC_SUPABASE_*`, `SUPABASE_SECRET_KEY` | For Phase 5; not used yet |

The owner's product limits (alert thresholds, investigator limits) are in code, in
[src/config/owner-settings.ts](src/config/owner-settings.ts), so every change is reviewed.

---

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server on http://localhost:3000 |
| `npm run build` / `npm start` | Production build and serve |
| `npm run lint` | ESLint |
| `npm run typecheck` | Route type generation and TypeScript check |
| `npm test` | Vitest unit tests |
| `npm run check` | Lint, typecheck and unit tests together |
| `npm run test:e2e` | Playwright end-to-end tests (desktop and phone) |
| `npm run db:verify` | Apply every migration and the seed to PostgreSQL (PGlite) from empty, and test Row Level Security |
| `npm run setup:env` | Create `.env.local` with random local secrets |
| `npm run mock:reset` | Reset the local demo data |
| `npm run ocr:assets` | Copy the OCR and PDF assets into `public/vendor` again |
| `npm run db:check-remote` | Read-only checks against a Supabase development project (Phase 5) |

---

## Testing

| Suite | What it covers | Count at `phase-4-complete` |
|---|---|---|
| Unit (Vitest) | Domain rules, services with ownership checks, mock repositories, tariffs against their official values, frozen migrations | 653 tests in 40 files |
| Database (`db:verify`) | All 22 migrations applied from empty: RLS on every table, grants, two users who cannot see each other's data, a signed-out visitor who can read nothing, cascades on account deletion | All checks pass |
| End-to-end (Playwright) | Real browser flows on desktop Chromium and a Pixel 7 phone profile | 53 tests |
| Layout widths (Playwright) | Every page, signed in and public, at 320 px (small phone), 1024 px (small laptop) and 2560 px (wide monitor): nothing may make the page scroll sideways | Added after the tag; part of the end-to-end run |

- Each end-to-end test starts from **fresh demo data** (`POST /api/test/reset`). This route works only with the
  in-memory mock, `E2E_TEST_RESET=1` and outside production; otherwise it answers 404.
- **GitHub Actions CI** runs lint, typecheck, unit tests, `db:verify` and the build, then the end-to-end tests, on
  every push (any branch) and every pull request.
- On Windows, if Vitest fails every file at collection, run `npx vitest run --pool=vmThreads`
  (see [docs/known-issues.md](docs/known-issues.md), P3-9). CI on Linux is unaffected.

---

## Database (Supabase)

The schema is ready for Supabase PostgreSQL and lives in [supabase/migrations/](supabase/migrations/), with
**22 migrations** applied in filename order.

- Every table has **Row Level Security enabled and default access removed in the same file that creates it**.
- User-owned tables carry `user_id` and point to their connection through a composite owner key, so a row can only
  belong to its owner's connection.
- Tariff tables are shared reference data: signed-in users can read approved rows, and no normal user can write them.
- **Committed migrations are frozen.** A unit test checks each file's hash, and changes always come as new migrations.
- Until Phase 5 the app uses the **mock adapter**, which mirrors the same rules (ownership, append-only readings,
  one bill per month, cascades). The Supabase adapter will implement the same repository interfaces.

Details: [docs/database.md](docs/database.md).

---

## Architecture

```
page (src/app)  →  server action (src/modules)  →  service (src/services)  →  repository interface (src/data/repositories)  →  adapter (mock now, Supabase in Phase 5)
                                                         ↘ pure domain logic (src/domain)
```

- **Pages are thin.** Session-dependent content streams in behind `<Suspense>` (Next.js Cache Components).
- **Services** check the signed-in user on every call and return a `Result` (`{ ok, value }` or `{ ok: false, error }`).
  Another user's record is always "not found".
- **Domain code is pure**: no input or output, fully unit-tested.
  - Money is integer **paisa**.
  - Quantities are decimal strings compared exactly.
  - Dates are Asia/Karachi days.
- **The proxy is not the security boundary.** `src/proxy.ts` only redirects signed-out visitors; every page and
  action verifies the session on the server.
- **No background jobs.** Everything is worked out on request, so it runs on a serverless host.

Full details and key decisions: [docs/architecture.md](docs/architecture.md).

---

## Project structure

```
src/
  app/            Routes: (app)/ signed-in pages, (auth)/ login, api/ uploads, files and the test reset
  components/     UI primitives (shadcn/ui), layout, charts, dashboard, feedback states, forms, brand
  modules/        Feature server actions and components: auth, connections, readings, bills, documents,
                  estimates, budget, investigator, simulator, alerts
  services/       One service per feature, plus the composition root (services/index.ts)
  domain/         Pure rules: readings, bills, tariffs, forecast, budget, investigator, simulator, alerts, shared
  data/
    repositories/ Interfaces every adapter implements
    mock/         Mock adapter: JSON-file or in-memory database, repositories, demo seed
    reference/    Providers, categories, approved tariffs and peak hours, each with its official source
    storage/      File storage interface and the mock implementation
  config/         Environment (server-only), navigation, routes, owner settings
  lib/            Validation schemas, security (encryption, sessions), utilities
supabase/         config.toml, migrations/, seed.sql
scripts/          setup-env, reset-mock-db, verify-migrations, copy-ocr-assets
tests/            unit/, e2e/, remote/ (Phase 5 checks), support/
docs/             Guides, plans and reviews (below)
```

---

## Tariffs and official sources

- Rates are loaded only from **NEPRA determinations, government SRO notifications, and published DISCO or K-Electric
  schedules**. Each row records its source, and anything that cannot be confirmed is marked unavailable.
- Tariffs are **versioned**. New rates never overwrite old ones. A backdated tariff is added by a reviewed migration
  that records what it replaces.
- Loaded (owner-approved): the 2026 residential versions for 12 providers, quarterly and fuel adjustments, and the
  sales tax rule. Not loaded: electricity duty, PTV fee, debt service surcharge, further tax and the Karachi municipal
  charge. These are listed under "Not included" instead.
- How to add a newly notified tariff: [docs/tariff-update.md](docs/tariff-update.md). The research and sources are in
  [docs/tariff-review-2026.md](docs/tariff-review-2026.md).

---

## Security and privacy

- **Secrets stay local.** They live only in `.env.local` (git-ignored); every environment has its own. Production
  refuses to start without real secrets. **Never commit `.env.local`, keys, or real bills.**
- **Reference numbers:**
  - encrypted with AES-256-GCM;
  - fingerprinted with HMAC-SHA256 for duplicate checks;
  - shown masked;
  - protected by keyrings that can be rotated.
- **Demo sign-in** uses scrypt-hashed passwords and an HttpOnly, SameSite cookie signed with HMAC. An unknown email
  and a wrong password get the same answer.
- **Uploads** go through a route handler with origin and CSRF checks, a 10 MB limit, a file-signature check and
  removal of photo location data. Files are served only to their owner (`private, no-store`).
- **OCR runs in the browser.** The recognised text stays on the device; only the reviewed values are sent.

Details: [docs/security.md](docs/security.md).

---

## Roadmap

- **Phase 5A, real database and login:**
  - Supabase development project and all migrations;
  - the Supabase adapter behind the existing repository interfaces (mock stays available);
  - email service, then login;
  - Row Level Security tested with two real users;
  - account deletion and data export, and a privacy notice;
  - production project, backups and a restore test, then the switch-over.

  Plan: [docs/phase-5a-plan.md](docs/phase-5a-plan.md).
- **Phase 5B:** bill files on Supabase Storage and hosting.
- **Not planned yet:** email, SMS, WhatsApp or push notifications; paid APIs; automatic tariff scraping; payments.

Open items and limits of each phase: [docs/known-issues.md](docs/known-issues.md).

---

## Documentation

| Document | What it covers |
|---|---|
| [docs/setup.md](docs/setup.md) | Install, run, test and create the database |
| [docs/architecture.md](docs/architecture.md) | Layers, folders, key decisions, each feature's design |
| [docs/database.md](docs/database.md) | Schema, migrations, Row Level Security and the mock adapter |
| [docs/security.md](docs/security.md) | Secrets, reference-number encryption, key rotation, sessions |
| [docs/forecast.md](docs/forecast.md) | Forecast method, minimum data, backtest, unit budget |
| [docs/tariff-review-2026.md](docs/tariff-review-2026.md) | Tariff research with official sources |
| [docs/tariff-update.md](docs/tariff-update.md) | How to add a newly notified or backdated tariff |
| [docs/phase-4-plan.md](docs/phase-4-plan.md) | Investigator, simulator and alerts: plan, rules and worked examples |
| [docs/phase-5a-plan.md](docs/phase-5a-plan.md) | Real database and login: steps, keys, costs, open questions |
| [docs/new-machine-setup.md](docs/new-machine-setup.md) | Setting up a second computer for Phase 5A |
| [docs/known-issues.md](docs/known-issues.md) | Open items and limits, per phase |
| [AGENTS.md](AGENTS.md) | Notes for coding agents about this Next.js version |

---

## Contributing rules

- **Small steps, each on its own branch and pull request.** All checks must pass before merging:
  - lint, typecheck and unit tests;
  - `db:verify`;
  - the build;
  - the end-to-end tests.
- Before each commit, review `git status` and the full diff. After it, confirm the committed test count.
- **Migrations:** new ones only. Turn on Row Level Security and remove default access in the same file that creates a
  table. Add the new file's hash to `FROZEN_MIGRATIONS` and any new grants to `ALLOWED` in
  `scripts/verify-migrations.mjs`. Never weaken either check.
- **Data:** synthetic data only. No secrets, no real bills, no force-pushes.
- **New features** follow the same layers: pure domain logic with tests, then a repository interface with a mock
  implementation, then a migration, then the service, the page and navigation
  (see [docs/architecture.md](docs/architecture.md#adding-a-feature-in-a-later-phase)).

---

## Tech stack

Next.js 16 (App Router, Cache Components, server actions) · React 19 · TypeScript (strict) · Tailwind CSS 4 ·
shadcn/ui (Radix) · Zod 4 · Recharts · Tesseract.js and pdf.js (in-browser bill reading) · Vitest · Playwright ·
PGlite (database checks) · Supabase CLI · Supabase PostgreSQL, Auth and Storage (from Phase 5)
