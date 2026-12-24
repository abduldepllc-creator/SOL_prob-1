# BijliWise architecture

BijliWise is a Next.js (App Router) application written in strict TypeScript.
The codebase is layered so that the UI never knows where data lives. A mock
adapter is used now; Supabase will plug in at Phase 5 behind the same interfaces.

```
UI (app/, components/, modules/*/components)
  │  server components read data · client components call server actions
  ▼
Server actions (modules/*/actions.ts)       ← re-verify the session on every call
  · route handlers (app/api/uploads, app/api/files/[id]) for raw file upload and download
  ▼
Services (services/)                         ← validation, business rules, view models
  ▼
Repository interfaces (data/repositories/)   ← typed, async, Result-returning, user-scoped
  ▼
Adapter: data/mock/  (Phases 1–4)  ·  data/supabase/  (Phase 5)
         data/storage/ FileStorage: mock (disk or memory) now · Supabase Storage in Phase 5
```

Domain logic in `src/domain/` is pure TypeScript with no I/O. It covers money, decimals, reference
numbers, meter registers, Asia/Karachi time, usage calculations, bill reconciliation, the bill
text parsers, and file signatures/metadata stripping. It can be imported from anywhere,
including client components and tests.

## Folder structure

```
src/
  app/                    Routes only (thin). (app)/ = authenticated shell, (auth)/ = login
  components/
    ui/                   shadcn/ui primitives (Radix-based), themed with BijliWise tokens
    layout/               Sidebar, mobile nav, header, user menu, page header
    dashboard/            Stat card, setup checklist, recent activity
    charts/               UsageChart (Recharts): estimated usage, gaps shown as "no data", table view
    feedback/             Empty / error / loading states, illustrative labels, memory-mode notice
    forms/                Accessible form field wrapper, unique field ids (useFieldIds), native select
    brand/                Logo
  modules/
    auth/                 Session helpers (server.ts), server actions, login + profile forms
    connections/          Server actions, labels, connection form / list / actions
    readings/             Reading actions, reading form + history, meter replace / correct forms
    bills/                Bill actions, form model, bill form, new-bill flow (upload → read → review)
      ocr/                Browser-only document reader (pdf.js text layer, Tesseract.js OCR)
    documents/            Upload client, photo input, discard action
  services/               Auth, profile, connection, reading, usage, bill, document, dashboard + composition root
  domain/                 Pure types and functions (no I/O): shared/, connections/, readings/, bills/, files/
  data/
    repositories/         Interfaces every adapter implements
    mock/                 Mock adapter: JSON-file database, repositories, demo seed
    storage/              FileStorage interface + mock implementation
    reference/            Provider + tariff-category reference data (mirrors seed.sql)
    supabase/             Placeholder for the Phase 5 adapter (README only)
    index.ts              getRepositories(): picks the adapter from DATA_ADAPTER
  lib/
    validation/           Zod schemas shared by client (instant feedback) and server
    security/             Reference-number encryption, session tokens, demo passwords
    utils/                cn(), formatting
  config/                 Env (server-only), site, navigation, routes, i18n
  types/                  Result / AppError
  app/api/                uploads (POST) and files/[id] (GET): the only ways files go in or out
  proxy.ts                Optimistic redirect for signed-out users (Next 16 "proxy"); skips /api and /vendor
supabase/                 config.toml, migrations/, seed.sql
scripts/                  setup-env, reset-mock-db, verify-migrations, copy-ocr-assets
public/vendor/            (gitignored) self-hosted OCR and PDF assets copied from node_modules
tests/unit · tests/e2e    Vitest and Playwright
```

**Deviation from the suggested structure:** `src/data/reference/` was added. It holds the
provider and tariff-category reference data that the mock adapter serves. A unit test
checks it against `supabase/seed.sql`, so the two cannot drift apart. `components/feedback`,
`components/forms` and `components/brand` keep shared UI out of `components/ui`, which
stays reserved for shadcn primitives.

## Key decisions

| Decision | Why |
|---|---|
| **Result envelope** (`types/result.ts`) | Repositories and services return `{ ok, value } \| { ok: false, error }` for expected failures (validation, not found, conflict). This gives forms predictable field errors without exceptions. |
| **Ownership in every repository call** | Each user-owned method takes `userId`. Another user's record is reported as `NOT_FOUND`, never `FORBIDDEN`, which mirrors RLS and doesn't reveal that the record exists. |
| **Reference numbers protected in the app** | AES-256-GCM ciphertext, an HMAC fingerprint for duplicate checks and the last 4 characters for display. The plaintext is never stored, and the UI only ever receives the masked form. |
| **Integer paisa for money** | `domain/shared/money.ts`. No floating-point rupees. |
| **Decimal strings for quantities** | `domain/shared/decimal.ts`. kW and multipliers are normalized strings matching `numeric(p,s)`, compared through scaled BigInts. |
| **Connections and meters are separate** | The connection holds supply facts (`meterType` = phase, sanctioned load, tariff category = billing class). A connection has many `meters` over time, with at most one active. The meter holds `meteringMode`, the **only** source of truth for time-of-use, and the `multiplier`. Each mode maps to registers (`standard → total`, `time_of_use → peak + off_peak`), so readings can store one value per register per meter, and net-metering (`import/export`) can be added later. The connection form stays simple: metering mode and multiplier on the form set or correct the active meter. |
| **Validation shared by client and server** | The same Zod schema validates on the client for instant feedback and again in the service. The server is always authoritative. |
| **Cache Components** (Next 16) | Session reads happen at request time behind `<Suspense>`. Page shells and navigation prerender, and session-dependent content streams in with skeleton fallbacks. `getCurrentUser()` calls `connection()` first, so nothing session-related is ever prerendered at build. |
| **Proxy is not the security boundary** | `proxy.ts` only redirects requests that have no session cookie. Every page and server action verifies the session through `requireUser()`. |
| **Readings are append-only** | A reading is never edited or deleted. A correction is a new reading that supersedes the old one, and both stay in the history. Only confirmed, non-superseded readings are used in calculations. Enforced in SQL and mirrored in the mock. |
| **Usage is calculated, never stored** | `domain/readings/usage.ts` works out each interval between consecutive effective readings **of the same meter** (never across a replacement): units = register difference × multiplier, daily average over the exact elapsed time. Usage is spread evenly over the days of each interval and always labelled *Estimated*. Days not covered by any interval are **missing data**, shown as gaps, never as zero. The first reading of a meter is a baseline. |
| **Meter settings lock** | Changing a meter's mode or multiplier after readings exist would re-price history silently, so it is blocked in the service and in SQL. A physical change is a replacement; a typo is a recorded correction with a warning and confirmation. |
| **Asia/Karachi everywhere** | `domain/shared/time.ts` turns instants into Karachi dates (UTC+5, no daylight saving) for day, week and month boundaries, future-date checks and form defaults. |
| **Bills are stored as entered** | Reconciliation (units vs readings × multiplier, charges vs total, due dates) produces neutral warnings only; saving is never blocked and the wording never says the provider made a mistake. |
| **OCR runs in the browser** | Tesseract.js (English) and pdf.js are loaded only when a file is chosen, from `/vendor` (self-hosted, no CDN). PDFs use their text layer first and fall back to OCR of rendered pages. The recognised text stays in the browser's memory; only the reviewed values, per-field provenance and reading metadata are sent. A detected reference number is sent once for a fingerprint comparison and shown masked. If reading fails, the file is kept and the user types the values. |
| **Per-provider parsers, none verified** | `domain/bills/ocr/layouts.ts` holds a generic layout and one config per provider. Every one has `testedOnRealSample: false` until it is checked against a real bill, and the review screen tells the user so. Only synthetic samples are in the repository. |
| **Uploads through a route handler** | `POST /api/uploads` takes the raw body (not a Server Action), checks Origin and a custom header (CSRF), enforces 10 MB while streaming, checks the real file signature, strips photo metadata (including location) and stores the file under a random name. `GET /api/files/[id]` serves a file only to its owner (`private, no-store`, `nosniff`). |
| **Estimates refuse rather than guess** (Phase 3) | `domain/tariffs/estimate.ts` is pure: it takes tariff data and one meter's period and returns either "Estimated charges before taxes" per tariff version, or `unavailable` with a reason (status not confirmed, prepaid, net metering, 5 kW+ without ToU readings, no approved tariff, …). Exact BigInt arithmetic (`domain/tariffs/arithmetic.ts`), each line rounded once to the paisa. Rules worked out rather than stated are returned as `derivedRules`. Items it cannot calculate are returned as `notIncluded`, never as zero. Sales tax is a separate line on "the charges shown". A period under two versions gets one estimate per version, never a blend; a version whose start date is uncertain also brings in its predecessor for periods touching the window. Days past the last approved version are never priced at old rates: the estimate covers the covered days' share and lists the rest as not included. Only approved rows are used (RLS, service and engine). The owner-approved real rows (round 5) are in `data/reference/approved-tariffs.ts`, mirrored by migration 0019; the mock adapter serves them by default (`MOCK_TARIFF_DATA=approved`, or `synthetic` for the made-up rows in `data/mock/synthetic-tariffs.ts`; unit tests use `synthetic`). |
| **Bill provenance is decided on the server** | On create, the browser sends the values exactly as read (`readValues`, payload form); the bill service swaps each into the final payload, validates it the same way and compares. The browser never sends `extracted` / `corrected` / `manual` (closes P2-6). |
| **RTL-ready** | `config/i18n.ts` drives `<html lang dir>`. Components use logical utilities (`ps/pe/ms/me/start/end`), and shadcn components were generated with RTL support. |

## Authentication (Phase 1: mock)

- `AuthRepository` (`signInWithPassword`, `signOut`, `getSessionUser`) is the only abstraction the services use.
- The mock implementation checks scrypt-hashed demo passwords, then issues an HMAC-signed token in an
  HttpOnly, SameSite=Lax cookie (`bw_session`, 7 days, `Secure` in production). The token holds only the user id and expiry.
- Unknown email and wrong password return the same error, and timing is equalized.
- Demo accounts (mock only):
  - `demo@bijliwise.test` / `bijliwise-demo`, the primary account with two demo connections.
  - `neighbour@bijliwise.test` / `bijliwise-demo`, a second account used to demonstrate data isolation.

## Mock data layer

See [database.md](database.md#mock-adapter) for details. In short:

- Data is persisted to a gitignored `.data/mock-db.json` (or kept in memory, chosen at startup). It is single-process only and must never run on serverless hosts.
- A failed write is rolled back and reported as an error; corrupt or outdated files are never overwritten.
- Writes are serialized, file replacement is atomic, and transactions roll back on error.
- Callers always get deep copies, never live records.
- The demo seed is regenerated if the file is deleted (`npm run mock:reset`).
- Every demo connection is named "(Demo)", and every reference number starts with `DEMO`.
- Demo readings and bills cover several months, with a time-of-use meter, a meter replacement, a
  corrected typo, a gap and an unusual week. Demo bill amounts are fixed example numbers, not
  calculated from any tariff.
- In memory mode the app shows a notice that changes are lost when the server restarts.

## Illustrative content

The Phase 1 illustrative dashboard was removed in Phase 2: the dashboard now shows usage
calculated from the user's readings, with a helpful empty state when there are none. Bill
estimates, the forecast and the unit budget are live from Phase 3 (below). The violet **Illustrative** badge
remains reserved for demo content in later phases.

## Bill estimate screen (Phase 3)

- `/connections/[id]/estimate`, `/tariffs` (read-only) and a dashboard card. All three read through
  `services.estimates` (`currentCycle`, `tariffOverview`), which check the signed-in user: another
  user's connection is "not found".
- **Cycle start:** the last bill's printed present reading and reading date. Without one, the user enters a start
  date and reading (GET parameters, validated), and without either there is no estimate.
- **Usage so far:** latest confirmed, non-superseded reading on the **same meter**, dated after the start day
  (Karachi date of the reading instant; bill dates are calendar days), minus the start, times the multiplier. A
  meter installed after the start gives a "meter replaced" refusal; a reading below the start gives a neutral
  "your reading and your bill do not agree".
- **Next reading date:** confirmed by the user; its month is the billing month. It is not a forecast: only the
  usage measured so far is priced, and the screen says so. The form posts to a server action
  (`modules/estimates/actions.ts`) that checks the date through `services.estimates.saveNextReadingDate` and saves it
  for the cycle (repository `nextReadings`, table `next_reading_dates`). A date in the page address still overrides it
  without saving. A new bill after the cycle start clears it. The dashboard uses the saved date to show the forecast.
- **Backdated tariffs:** a version that replaced a withdrawn one shows a short note on every estimate that uses it
  (see [tariff-update.md](tariff-update.md)).
- **Refusals:** every engine reason and every cycle state has its own screen saying what to do, with links
  (confirm status, add sanctioned load, meter settings, record a reading, add a bill, view tariffs).
- **Synthetic data:** `TariffData.synthetic` is true only for the mock adapter's made-up rates. The service
  refuses synthetic data when `NODE_ENV=production` (on top of the mock adapter being refused there), and the
  UI shows a non-dismissable "SYNTHETIC — not real rates" banner plus a badge on each figure. Migration 0016
  refuses synthetic sources in the database.
- **Identical versions:** when two tariff versions give the same lines and total for a period, one card is
  shown naming both (`VersionEstimate.sameAs`), with a short note; two cards only when they differ.
- The cycle states and forms are shared with the forecast page through `src/modules/estimates/cycle-view.tsx`.

## Forecast and unit budget (Phase 3, round 4)

- `/forecast` and `/budget` (connection picker, `?connection=<id>`), linked from the connection page and the
  dashboard. Method, minimum data and backtest: [forecast.md](forecast.md).
- `services.estimates.forecastCycle` forecasts the cycle's units (`src/domain/forecast/`), then prices low,
  likely and high **separately** with `estimateBill`; with no approved tariff it returns the units forecast only.
  Labelled "Estimated charges before taxes", never "your next bill", with "Not included" visible.
- `services.budgets` (`view`, `active`, `set`, `end`) checks the signed-in user on every call; another user's
  connection is "not found". `budgetStatus` (`src/domain/budget/budget.ts`) is pure. Units only.
- Repository `budgets` (`budget-repository.ts`), mock `mock-budget-repository.ts`, table `unit_budgets` (0017).
- The mock schema version is **7** (round 5 added saved next reading dates; Phase 4C added alert dismissals). A local mock database from an earlier
  round is refused at startup: run `npm run mock:reset` with the dev server stopped.

## Bill investigator (Phase 4A)

- `/investigator` (`?connection=<id>&bill=<id>`; default: first connection, newest bill), also linked from each bill
  page ("What changed?"). Phone first: bill picker, summary, findings, one card per comparison (key numbers table,
  units split, findings, the rupee split table), and "How this is worked out".
- `src/domain/investigator/` is pure: `investigate.ts` (comparisons, findings, wording), `split.ts` (the exact paisa
  split and its calculation order), `tariff-terms.ts` (official 200/100-unit limits with their source). The owner's
  limits are in `src/config/owner-settings.ts`. Method and worked examples: [phase-4-plan.md](phase-4-plan.md).
- `services.investigator.view` checks the signed-in user (another user's connection or bill is "not found") and reads
  only through repositories, so it needs nothing new for Supabase. Tariff rows feed neutral notes only and are skipped
  rather than used if they are synthetic in production.
- New bill field `readingEstimated` (migration 0021): mock bills saved before it read as "not answered" (no mock schema
  change).

## Usage simulator (Phase 4B)

- `/simulator` (`?connection=<id>`, and the typed change in the address: `go=1&quantity=…&watts=…&hours=…&days=…`,
  "after" values with a `2` suffix, `peak`/`offPeak` for time-of-use meters). A plain GET form: nothing is saved and
  there is no table. Phone first: starting point, change form, units table, slab and status notes, rupee change, not
  included, "How it works".
- `src/domain/simulator/simulate.ts` is pure: parsing and limits, exact units (BigInt hundredths), before/after per
  starting figure, slab crossings, status notes.
- `services.simulator.view` checks the signed-in user, takes the starting point from `estimates.forecastCycle` (else the
  newest usable bill) and prices before and after with `estimates.estimate`, so the same tariff rules, refusals and
  "not included" list apply. Method and worked examples: [phase-4-plan.md](phase-4-plan.md).
- Time-of-use homes see the provider's peak hours next to the hours boxes, from `src/data/reference/peak-hours.ts`
  (sourced in docs/tariff-review-2026.md §0b; display only).
- End-to-end tests start each test from fresh demo data: `tests/e2e/fixtures.ts` calls `POST /api/test/reset`, which
  resets the in-memory mock database only when `E2E_TEST_RESET=1` (set by `playwright.config.ts`), the mock adapter runs
  in memory, and it is not production. Otherwise the route answers 404.

## In-app alerts (Phase 4C)

- `/alerts`, with a count on the menu (sidebar and the phone menu button) and a line on the dashboard. In-app only:
  alerts are worked out when a page opens; no email, SMS or background job.
- `src/domain/alerts/alerts.ts` is pure: one rule per type (bill due, meter reading expected, unit budget, slab /
  protected / lifeline limit, use increase per day, forecast change), each with a stable key and a severity; then
  dismissals (`applyDismissals`) and grouping per connection (`groupAlerts`: the units and forecast are said once, the
  low-confidence note once). Limits come from `OWNER_SETTINGS.alerts`. Rules and "worse" per type:
  [phase-4-plan.md](phase-4-plan.md) (Phase 4C).
- `services.alerts` (`src/services/alert-service.ts`) checks the signed-in user, gathers each connection's facts from
  the same services as the forecast page (`estimates.forecastCycle`, `slabLimits`, bills, budget) and works out the
  forecast as it stood 7 days ago by running the estimate service on the readings and bills up to that day. `dismiss`
  accepts only an alert showing now on the user's own connection; otherwise "not found".
- `src/modules/alerts/server.ts` caches the list per request (React `cache`), so the menu count and the page share
  one calculation. The dismiss server action revalidates the layout so the count follows.
- Dates are Asia/Karachi days (`toDateKey`); the day limits change at Karachi midnight.

## Adding a feature in a later phase

1. Domain types and pure logic go in `src/domain/<feature>/`, with unit tests.
2. A repository interface goes in `src/data/repositories/`, with the mock implementation and its tests.
3. Add a new SQL migration (never edit an applied one) and RLS policies.
4. Add a service in `src/services/`, wired up in `services/index.ts`.
5. Add server actions and components in `src/modules/<feature>/`, and the route in `src/app/(app)/`.
6. Set `available: true` for the destination in `src/config/navigation.ts`.
