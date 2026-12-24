# Known issues and deferred items

The first sections come from the Phase 1 security and architecture audit; they were deliberately
**not** fixed in the Phase 1 corrections. Phase 2 items are listed further down. Each one has a target phase. The corrected items (C1,
I1, I2, I4, I5, I7, M1, M4, M7 and part of I6) are covered by regression tests and described in
[database.md](database.md) and [security.md](security.md).

## Deferred to Phase 5 (Supabase Auth and the Supabase adapter)

| Id | Issue | Plan |
|---|---|---|
| I3 | **No server-side session revocation (mock auth).** Signing out deletes the cookie, but a copied token stays valid until it expires (7 days). Tokens carry no random id (jti), so two tokens for the same user in the same second are identical. | Replaced by Supabase Auth sessions (refresh-token revocation) in Phase 5. Acceptable meanwhile because the mock adapter is refused in production. |
| M2 | Session cookie has no `__Host-` prefix. | Revisit with the Supabase Auth cookie configuration. |
| M3 | No rate limiting or lockout on sign-in. | Supabase Auth rate limits, plus app-level limits on server actions. |
| I6 (rest) | **Clients can write `electricity_connections` directly** through the API, so an owner could store a value that bypasses the app's encryption (the stricter CHECK now rejects plaintext and malformed payloads, but cannot prove a payload is genuine). | Remove INSERT/UPDATE on `electricity_connections` (and `meters`) from `authenticated`; route writes through the server or a single RPC, which also creates the first meter in the same transaction. |
| P2-1 | **Clients can also write the Phase 2 tables directly** (readings, bills, documents, OCR metadata) within RLS. They can only touch their own rows, readings stay append-only, and every cross-user link is blocked by composite FKs, but values bypass the app's validation (for example `field_sources` keys, or an `ocr_extractions` row claiming a parser was tested). | Same as I6: decide per table in Phase 5 whether writes go only through the server. |
| P2-2 | **Storage uploads need a server credential.** The bucket deliberately has no client INSERT policy; the Phase 5 upload route must write with a server-only key and keep all current checks. | Phase 5 Supabase Storage adapter. |

Already done for I6: `profiles` UPDATE is limited to `full_name` and `phone`; `meters` INSERT and
UPDATE are column-limited; the ciphertext and fingerprint CHECKs are exact.

## Other remaining minor items (unscheduled)

| Id | Issue |
|---|---|
| M5 | The mock database validates only the shape of the file (arrays present, schema version), not each record. |
| M6 | `npm run setup:env` sets mode 0600 on `.env.local`, but on Windows that does not restrict ACLs. |
| M8 | `supabase/config.toml` and `supabase db push --include-seed` have not been validated with the Supabase CLI. |
| M9 | If the signup trigger fails, a user has no profile and the app offers no way to create one. |
| M10 | Fingerprint plus last four characters would allow brute-forcing a reference number (about 10¹⁰ guesses) if the hash key leaked. The hash key must be protected as strictly as the encryption key. |
| M11 | Demo credentials are shown whenever the mock adapter is active. This is intended for development; production refuses the mock adapter. |
| M12 | Locally, E2E tests use the public development keys unless `.env.local` exists, because the Playwright web server sets no secrets. CI now generates throwaway keys first. |

Resolved in Phase 3: **Meters** — meter periods can no longer overlap (`meters_no_overlapping_periods`, migration 0013, mirrored in the mock; null dates are unbounded).

Resolved in Phase 2: once a meter has readings, its metering mode and multiplier are locked (service and SQL); a physical change uses **Replace meter** and a wrong value uses the recorded **Correct meter settings** flow.

## Phase 2 limitations

| Id | Item |
|---|---|
| P2-3 | **No bill layout is verified on a real bill.** Every parser (generic, nine DISCOs, K-Electric) has `testedOnRealSample: false` and was built from synthetic text only; the review screen says so and every value must be checked. Mark a layout as tested only after checking it against a real bill (which must not be committed). |
| P2-4 | OCR is English only and runs on the user's device; the first run downloads about 3 MB of language data from this app and can be slow on older phones. Photos taken at an angle or in poor light are often not readable; the app then falls back to manual entry and keeps the file. |
| P2-5 | Readings cannot be deleted one by one (append-only by design). A wrong reading is fixed by a correction; it disappears only with its connection or account. |
| P2-6 | **Resolved in Phase 3.** The browser sends the values as read; the server decides provenance on create and on edit. Remaining limit: OCR runs in the browser, so the server still trusts the browser's report of *what was read* (it can no longer claim a value it reports differently was "extracted"). |
| P2-7 | Uploads never attached to a bill or reading are removed after 24 hours, but the sweep runs only when the server starts. A scheduled job is needed for long-running deployments (Phase 5). |
| P2-8 | If deleting a stored file fails after its record was deleted, the file stays until the next startup sweep, which also removes files no record points to (a warning is logged; nothing is shown to the user). On Supabase this needs a scheduled job (Phase 5). |
| P2-9 | Rendering a PDF for review shows at most 2 pages and reads text from at most 4. |

## Needs a real Supabase environment to confirm

PGlite (`npm run db:verify`) emulates Supabase's roles, `auth.uid()` and default privileges, but
cannot prove the following:

- `supabase db reset` / `db push` on a fresh project, including `--include-seed`.
- Supabase's actual default privileges (the emulation follows the documented defaults).
- `auth.uid()` resolved from a real JWT (`request.jwt.claims`) through PostgREST.
- `handle_new_user` firing on a real `auth.users` insert during signup.
- That the keys in `supabase/config.toml` are valid.
- That `pgcrypto` and `btree_gist` install into the `extensions` schema.
- That the deferred constraint trigger (connection requires an active meter) works through the
  Phase 5 RPC.
- The `bijliwise-documents` bucket and its policies on real Supabase Storage. `db:verify` checks
  them against a stand-in `storage` schema (tables, `storage.foldername()`, RLS), not the real
  Storage API, its size and MIME enforcement, or uploads.
- That `replace_meter()` and the reading/correction triggers behave the same when called through
  PostgREST with a real user JWT.
- That cascades from `auth.users` remove every Phase 2 row on a real project (checked in PGlite).

## Phase 3 (tariffs and estimates) — open items

| Id | Item |
|---|---|
| P3-1 | ~~No real rate is approved.~~ **Round 5:** V1, V2, QTA Q2/Q3, FFCA, sales tax and the income tax note are approved and loaded (migration 0019; tariff review §0e). Not loaded: see P3-13 to P3-15. |
| P3-2 | Electricity duty, PTV fee, debt service surcharge and further tax are listed as "not included, unconfirmed". Rupee budgets stay off until each is confirmed as charged or not (see the tariff review). |
| P3-3 | Long billing periods are pro-rated to the days of the billing month (decided). When the Consumer Service Manual's 30-day method gives a different total or slab, the estimate shows a note with both. |
| P3-4 | The estimate screen prices the usage **so far**; the forecast page projects the whole cycle (round 4). The forecast is tested only on synthetic households (mean error 14.1%): its accuracy for real homes is unknown. See [forecast.md](forecast.md). |
| P3-6 | ~~The demo seed's bills did not line up with its readings.~~ **Fixed in round 4:** the demo bills follow the readings (tested), and Home (Demo) is 4 kW, unprotected. |
| P3-7 | ~~The uncertain-start note showed ISO dates.~~ **Fixed in round 4:** it reads "1 Feb 2026". |
| P3-8 | The Tariffs page lists tax rules once, from the last provider loaded (tax rules are not provider-specific except for exclusions, which are shown per provider). |
| P3-9 | In this Windows environment, Vitest 5's default reporter sometimes fails every file at collection ("Cannot read properties of undefined (reading 'config')"). In round 4 it also hit unchanged files with the JSON reporter. `--pool=vmThreads` (with `--reporter=json --outputFile=<file>`) runs every test normally. CI (Linux) is unaffected. |
| P3-10 | ~~The next reading date is not stored.~~ **Fixed in round 5:** saved per connection for the cycle (`next_reading_dates`, migration 0018), cleared by a new bill, and the dashboard shows the forecast. Round 6: a cycle started from a reading the user typed (no bill) now works too (start saved with the date, migration 0020). If the date is missing, the dashboard asks for it in simple words. |
| P3-11 | The forecast uses only the user's readings and bills (no weather, holidays or appliance changes). The 365-day shift for "same period last year" ignores leap days. |
| P3-12 | V3 (Annex-B-1, XWDISCOs from about 13-01-2027) stays draft: both official copies found are blurred (tariff review §0d). XWDISCO cycles past 13-01-2027 show the partial-coverage message (tested). |
| P3-13 | V1 time-of-use energy rates for the 11 XWDISCOs are not loaded: the Annex-A-1 cells are unreadable in all 13 official copies. A ToU period under V1 at an XWDISCO gets no estimate ("tariff incomplete"). |
| P3-14 | Minimum monthly charges are not loaded (footnote blurred). Where one would apply (no fixed charge, e.g. lifeline), the estimate lists it as "not included". |
| P3-15 | FFCA for lifeline, prepaid and EV charging in January–February 2027 is unconfirmed (S.R.O. 2353 names no exempt group; those months' FCA decisions are not issued). Those users see it as "not included". |
| P3-18 | Karachi municipal charge (MUCT) is listed as "not included" for K-Electric (cantonment areas exempt); not calculated. |
| P3-16 | Debt service surcharge: researched, not loaded. S.R.O. 408(I)/2023 itself was not found in an official copy (tariff review §0f). |
| P3-17 | A backdated tariff is added by a manual, reviewed migration (docs/tariff-update.md); nothing checks NEPRA automatically. |
| P3-5 | Residential status, prepaid and net metering are user-declared. The app does not check them against usage history. |

## Phase 4A (bill investigator) — open items

| Id | Item |
|---|---|
| P4-1 | The split prices the units and days parts at the earlier bill's **own average price per unit** (energy charge ÷ units). Everything a change in that average price explains goes to "slab or rate change"; it is not split further into slab, status and tariff. The neutral notes (slab changed, above 200 units, new tariff) say which of those happened. |
| P4-2 | Billing days are known only when the bill for the month just before is saved with a reading date. Otherwise days are "not known" and the units part includes them (said on the page). |
| P4-3 | "Was the reading estimated?" is answered by the user (migration 0021); OCR does not read it. Older bills stay "not answered". |
| P4-4 | ~~Different starting reading and own readings shown as information only.~~ Resolved 2026-12-25 (decisions 3a and 3b): both are now "worth checking" within the owner's limits. |
| P4-5 | Own readings are compared with the bill only on the bill's own reading dates (same day, Pakistan time). A reading a day earlier or later is not compared. |
| P4-6 | The demo bills' energy line is the demo units × an illustrative Rs 35 (not a tariff), so the demo split reads sensibly. The demo Home bill that spans the meter replacement bills the new meter only, which the page explains. |

## Phase 4B (usage simulator) — open items

| # | Item |
|---|---|
| P4B-1 | No typical watts are shown: no reliable source could be confirmed (the US DOE page returned "not found" on 2026-12-25). The user types the watts from the label. |
| P4B-2 | One appliance at a time. Several changes at once are not combined. |
| P4B-3 | The provider's peak hours are shown next to the hours boxes, from the sourced findings in docs/tariff-review-2026.md §0b (`src/data/reference/peak-hours.ts`), for information only. They are not tariff rows yet, daylight-saving adjustments are not applied, and the hours typed are not checked against them (only peak plus off-peak at most 24). |
| P4B-4 | For a period longer than a month, the estimate bills a month's share and moves the rest to the next bill (existing rule); the page says the change is for this bill's share. |
| P4B-5 | The MDI is not known, so a time-of-use fixed charge is "at least" and counted the same before and after; a change that alters the MDI is not reflected. |
| P4B-6 | A protected home going above 200 units may lose protected status in later months under the tariff terms; the simulator only applies this month's existing rule and does not predict later months. |
| P4B-7 | End-to-end tests reset the in-memory demo data before each test (`POST /api/test/reset`, answered only with the mock adapter in memory, `E2E_TEST_RESET=1` and not in production). Uploaded files kept in memory are not cleared; no record points to them after a reset. |

## Phase 4C (in-app alerts) — open items

| # | Item |
|---|---|
| P4C-1 | BijliWise does not record payments, so a bill whose due date has passed shows "The bill’s due date has passed" until it is dismissed, a newer bill is saved, or 14 days after the due date (`hidePassedDueAfterDays`). It never says "unpaid". |
| P4C-2 | The meter reading alert uses the next reading date the user confirmed or, if none, the date suggested from past bills' reading dates; with neither, there is no reading alert. |
| P4C-3 | The menu count is worked out when a page loads. It follows a dismissal at once, and other changes (a new bill or reading) on the next page load. Client-side navigation can keep the shared menu as it was until then. |
| P4C-4 | Limit alerts are for standard meters with a confirmed status; time-of-use homes get no slab or limit alerts. A slab limit counts only when the last bill was at or below it. |
| P4C-5 | The forecast change compares with the forecast as it would have been worked out 7 days ago from the readings and bills saved by then; readings or bills entered later for earlier dates change that comparison. |
| P4C-6 | After a meter replacement in the current cycle there is no cycle, so only bill alerts are shown until the next bill. |
| P4C-7 | With synthetic tariff data in production nothing that rests on the tariff or the forecast is shown; bill alerts still work. |
| P4C-8 | The mock database schema is now version 7 (alert dismissals). An older local file database (`MOCK_DB_PERSISTENCE=file`) needs `npm run mock:reset`. |
