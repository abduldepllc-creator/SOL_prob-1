# BijliWise architecture

BijliWise is a Next.js (App Router) application written in strict TypeScript.
The codebase is layered so that the UI never knows where data lives. A mock
adapter is used now; Supabase will plug in at Phase 5 behind the same interfaces.

```
UI (app/, components/, modules/*/components)
  │  server components read data · client components call server actions
  ▼
Server actions (modules/*/actions.ts)       ← re-verify the session on every call
  ▼
Services (services/)                         ← validation, business rules, view models
  ▼
Repository interfaces (data/repositories/)   ← typed, async, Result-returning, user-scoped
  ▼
Adapter: data/mock/  (Phases 1–4)  ·  data/supabase/  (Phase 5)
```

Domain logic in `src/domain/` is pure TypeScript with no I/O. It covers money, decimals, reference
numbers and meter registers, and it can be imported from anywhere, including client
components and tests.

## Folder structure

```
src/
  app/                    Routes only (thin). (app)/ = authenticated shell, (auth)/ = login
  components/
    ui/                   shadcn/ui primitives (Radix-based), themed with BijliWise tokens
    layout/               Sidebar, mobile nav, header, user menu, page header
    dashboard/            Stat card, consumption chart, setup checklist, recent activity
    feedback/             Empty / error / loading states, illustrative labels, coming soon
    forms/                Accessible form field wrapper
    brand/                Logo
  modules/
    auth/                 Session helpers (server.ts), server actions, login + profile forms
    connections/          Server actions, labels, connection form / list / actions
  services/               Auth, profile, connection, dashboard services + composition root
    illustrative/         Clearly labelled demo content for the Phase 1 dashboard
  domain/                 Pure types and functions (no I/O)
  data/
    repositories/         Interfaces every adapter implements
    mock/                 Mock adapter: JSON-file database, repositories, demo seed
    reference/            Provider + tariff-category reference data (mirrors seed.sql)
    supabase/             Placeholder for the Phase 5 adapter (README only)
    index.ts              getRepositories(): picks the adapter from DATA_ADAPTER
  lib/
    validation/           Zod schemas shared by client (instant feedback) and server
    security/             Reference-number encryption, session tokens, demo passwords
    utils/                cn(), formatting
  config/                 Env (server-only), site, navigation, routes, i18n
  types/                  Result / AppError
  proxy.ts                Optimistic redirect for signed-out users (Next 16 "proxy")
supabase/                 config.toml, migrations/, seed.sql
scripts/                  setup-env, reset-mock-db, verify-migrations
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

## Illustrative content

Phase 1 has no readings, bills or tariff engine, so dashboard consumption and bill figures
come from `services/illustrative/dashboard-illustration.ts`. This is a fixed example, typed
`kind: "illustrative"`, and it is always rendered with the violet **Illustrative** badge and an
explanatory notice. Violet with a dashed outline is reserved exclusively for demo content.

## Adding a feature in a later phase

1. Domain types and pure logic go in `src/domain/<feature>/`, with unit tests.
2. A repository interface goes in `src/data/repositories/`, with the mock implementation and its tests.
3. Add a new SQL migration (never edit an applied one) and RLS policies.
4. Add a service in `src/services/`, wired up in `services/index.ts`.
5. Add server actions and components in `src/modules/<feature>/`, and the route in `src/app/(app)/`.
6. Set `available: true` for the destination in `src/config/navigation.ts`.
