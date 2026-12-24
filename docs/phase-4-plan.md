# Phase 4 plan: bill investigator, usage simulator, in-app alerts

**Status (2026-12-24): plan approved, owner decisions recorded below. Phase 4A (bill investigator) is built on branch
`phase-4a-investigator`, one pull request. Phase 4B (simulator) and 4C (alerts) are not started.**

**Order (owner decision 7, 2026-12-24):** Phase 4 is built **here, on the local mock data**. Then Phase 5A (real
Supabase database and login) is done on the owner's second computer, using [new-machine-setup.md](new-machine-setup.md).
Then Phase 5B. This replaces the earlier order, "the real database and login before Phase 4".

## What Phase 4 is: confirmed against the original specification

The original product specification lists nine modules. Phases 1 to 3 built connections, bills, readings, the timeline,
estimates, the forecast and the unit budget. Phase 3's instructions listed what was left out: *"Bill change
investigator, usage simulator, alerts and notifications, real Supabase, hosted services, paid APIs, automatic tariff
scraping, and payments."* The 5A plan moved "all Phase 4 features (bill change investigator, usage simulator, alerts)"
out of 5A. So Phase 4 is exactly these three modules:

| Spec module | Phase 4 feature | Page (already in the menu as "coming soon") |
|---|---|---|
| G: Bill Change Investigator | Bill investigator | `/investigator` |
| H: Household Energy Simulator | Usage simulator | `/simulator` |
| I: Notifications and Alerts | In-app alerts | `/alerts` |

**Still out of Phase 4:** email, SMS, WhatsApp and push notifications (the spec says alerts work *"inside the
application"* first, and WhatsApp is not in the MVP); the real database (5A); bill file storage on Supabase (5B); paid
APIs or AI; automatic bill retrieval or tariff scraping; payments; any new tariff rates.

## Rules for every step

- **Small steps.** Each step below is one commit with its own tests. All checks pass before the next step starts: lint,
  typecheck, unit tests, `db:verify`, build, end-to-end. Before each commit: `git status` and a review of the full diff;
  after it, the committed test count is compared with the count that ran.
- **Demo data only.** Examples and tests use synthetic bills, readings and appliances. Nothing presented as real-world
  data is invented: no made-up tariff rates, no "typical bill" figures, no appliance wattages shown as facts.
- **No feature depends on the mock.** Every feature goes through the same layers as today: page → server action →
  service (checks the signed-in user) → repository interface → adapter. Specifically:
  - Calculations are pure functions in `src/domain/…`, with no knowledge of where data comes from.
  - Anything stored gets a **new migration** (Row Level Security on and default access removed in the same file, as
    always), a repository interface, and the mock implementation. `db:verify` covers it, so the Supabase adapter in 5A
    only has to implement the same interface.
  - No background jobs, timers or schedulers: they would not work on a serverless host. Alerts are worked out when a
    page is opened (see feature 3).
  - Nothing reads the mock's JSON file, the demo sign-in, or anything else that exists only in the mock.
- **Every call checks the signed-in user.** Another user's connection, bill or appliance is "not found".
- **Wording.** Plain language. Every rupee amount says "Estimated". The investigator never says a bill is wrong: a
  difference is "worth checking", never proof of overbilling (spec module G).
- **Committed migrations stay frozen.** New tables are added to `FROZEN_MIGRATIONS` and `ALLOWED`; neither check is
  weakened. Phase 4 migrations are applied to Supabase in 5A together with the earlier ones.

## Feature 1: bill investigator (Phase 4A)

Compares a chosen bill with earlier bills and the user's own readings for the same connection, and explains possible
reasons for each change. **Change from the plan:** decision 3 needs to know whether a bill's reading was estimated, which
nothing stored, so migration 0021 adds one optional column, `bills.reading_estimated`, answered by the user on the bill
form. Everything else is worked out from data already stored. As built, see "Phase 4A as built" below.

| Step | What | Tests |
|---|---|---|
| 4.1 | `domain/investigator`: compare two bills: billed units, billing days (from reading dates), units per day, amount payable, after-due amount. Each finding has the change, its size, possible reasons and "what you can check". | Unit tests with synthetic bill pairs: higher units, longer period with the same daily use, missing dates, equal bills, rounding. |
| 4.2 | Readings and meter: does this bill's previous reading match the last bill's current reading? A meter replacement or settings correction in between; multiplier; time-of-use registers. | Unit tests: continuous readings, a gap, a replaced meter, peak/off-peak. |
| 4.3 | Charges: each line-item type (energy, fixed charges, FPA, quarterly adjustment, taxes, arrears, credits, other); tariff category changed; an approved tariff version changed between the two periods. Arrears and credits are explained as carried-over amounts, not usage. | Unit tests per line-item type; a tariff-version change using the synthetic tariff rows. |
| 4.4 | The user's own readings in the bill period compared with the bill's units (when the user has readings at both ends). | Unit tests: match, difference within rounding, difference worth checking, not enough readings. |
| 4.5 | Service and `/investigator` page: choose a connection and a bill; compare with the previous bill (and the same month last year, if decision 2 says so). Empty, one-bill-only and error states; a table view. | Service tests (ownership: another user's bill is "not found"); end-to-end on desktop and phone with synthetic bills. |

## Feature 2: usage simulator (new table `appliances`)

The user lists appliances (name, wattage, quantity, hours per day) and sees estimated monthly units, plus what-if changes
(for example "AC 2 hours less per day"). The page says clearly that this is arithmetic on what the user typed, not a
measurement.

| Step | What | Tests |
|---|---|---|
| 4.6 | `domain/simulator`: units per appliance per day and per month (watts × quantity × hours ÷ 1000), exact decimal arithmetic, validation limits; what-if = the same list with changed hours or quantities, and the difference. | Unit tests: one appliance, many, zero hours, limits, rounding, what-if difference. |
| 4.7 | Migration `appliances` (user-owned, linked to one connection, RLS and grants in the same file), repository interface, mock repository, `db:verify` checks (another user cannot read or change them; anonymous visitors see nothing). | `db:verify`; mock repository tests; frozen-migration hash added. |
| 4.8 | Service and `/simulator` page: add, edit and remove appliances; monthly total; what-if panel; comparison with the connection's actual average daily units from readings, worded carefully ("your list explains about X of your metered units"). Optional rupee estimate per decision 4. | Service tests (ownership); end-to-end add / edit / what-if on desktop and phone. |

## Feature 3: in-app alerts (new table for dismissals)

Alerts are **worked out when a page is opened**, from current data, by pure rule functions, so no background job is
needed and they work the same on the mock and on Supabase. Only the user's "dismiss" choices are stored. Shown on
`/alerts`, as a count next to "Alerts" in the menu, and as a card on the dashboard. No email, SMS, WhatsApp or push.

| Alert (spec module I) | When it shows (thresholds are decision 5) |
|---|---|
| Meter-reading reminder | The saved next reading date is within N days, or no reading for longer than `MISSING_READING_THRESHOLD_DAYS` |
| Budget warning | The current cycle's likely forecast is above the unit budget |
| Consumption increase | Units per day this cycle are X% above the average of earlier cycles |
| Bill due-date reminder | A bill's due date is within N days (the app does not know whether it was paid, so it can be dismissed) |
| Forecast update | A new reading moved the likely end-of-cycle units by Y% or more |

| Step | What | Tests |
|---|---|---|
| 4.9 | `domain/alerts`: one pure rule per alert type, each returning a stable key, a message and a link to the page that explains it. Dates in Asia/Karachi. | Unit tests per rule: just below and above each threshold, no data, time-zone edges. |
| 4.10 | Migration `alert_dismissals` (user-owned; the alert key and when it was dismissed; RLS and grants in the same file), repository interface, mock repository, `db:verify` checks. | `db:verify`; mock repository tests; frozen-migration hash added. |
| 4.11 | Service, `/alerts` page, menu count and dashboard card; dismiss. A dismissed alert stays hidden until its situation changes (per decision 6). | Service tests (ownership); end-to-end: an alert appears, is dismissed, stays dismissed; desktop and phone. |

## Documentation

Each feature updates `docs/architecture.md`, `docs/database.md` (for the two new tables), `docs/known-issues.md` and
the README status. The new-machine guide's migration count is updated when migrations are added.

## Owner decisions (2026-12-24)

| # | Decision |
|---|---|
| 1 | Order: investigator, simulator, alerts. |
| 2 | Compare with the previous bill, and with the same month last year if it exists. |
| 3 | Worth checking: units per day changed by 20% or more **and** by at least 20 units; billing days differ by 3 or more; any estimated or missing reading. |
| 4 | Simulator: editable typical wattages with a source, labelled as examples. Show units and rupees. Scenarios are not saved. Rupee change = full estimate before minus full estimate after, never units × rate. |
| 5 | Alerts: 3 days before a reading date or due date; a 20% increase; within 10% of a slab limit, the 200-unit protected limit or the lifeline limit. |
| 6 | A dismissed alert returns once, only if the situation gets worse. |
| 7 | Unit budget only. |
| 8 | One pull request per feature. |

All limits are in one settings file, `src/config/owner-settings.ts`. **They are the owner's choices, not official rules.**
Official limits (200 units protected, 100 units lifeline) are kept separately, with their source, in
`src/domain/investigator/tariff-terms.ts`.

**Checked against the plan and the spec: no conflict.** Notes:
- Decision 3's "estimated reading" needed a new optional bill field (migration 0021, above).
- Decision 3 reads "20 units" as the change in the bill's **total** units (20 units a day would be far too high). When
  billing days are not known, the 20% is taken on total units, and the page says so.
- Decision 4 replaces the plan's "units first, rupees later": the simulator will show both.
- Decision 5 set no limit for the "forecast update" alert; decision 5a (below) sets it.
- Decision 5 adds "near a slab, protected or lifeline limit" alerts, which the plan did not list. That fits spec
  module I ("consumption increase warnings").

### Added 2026-12-25 (after the phone check of 4A)

| # | Decision |
|---|---|
| 3a | Also worth checking: the bill's starting reading differs from the last bill's final reading. Not after a meter replacement, and not when the previous month's bill is missing. |
| 3b | Also worth checking: your own reading and the bill's reading have the **same date** and differ by **more than 5 units**. A smaller difference is information only. Readings on other dates are not compared. |
| 5a | Forecast update alert (for 4C, recorded now): the likely forecast changes by 10% or more **and** by at least 20 units, or moves into a new slab; at most once a week. |

These are in `src/config/owner-settings.ts` (`ownReadingDifferenceUnits`, `alerts.forecastChange`) with tests.

## Phase 4A as built: the bill investigator

**Comparisons.** The chosen bill (default: the newest) against the previous saved bill, and against the bill for the
same month last year when there is one (shown once if it is also the previous bill). Billing days run from the reading
date of the bill for the month just before to this bill's reading date; without that bill they are "not known". Units
are compared **per day**, so a longer bill is not mistaken for higher use.

**The split, in paisa, in this order** (the order matters: each step is priced on what the steps before it left over).
E0 and E1 are the energy lines of the earlier and the chosen bill, U0 and U1 their units, D0 and D1 their days, and
Q = E0 × U1 ÷ U0 (this bill's units at the earlier bill's average price per unit), rounded to the paisa:

1. **Billing days** = E0 × (D1 − D0) ÷ D0, rounded (0 when days are not known; then step 2 includes it, and the page
   says so).
2. **Units (use per day)** = Q − E0 − step 1.
3. **Slab or rate change** = E1 − Q.
4. **Fixed charge**, 5. **fuel and quarterly adjustments**, 6. **taxes**, 7. **other charges**, 8. **arrears and
   credits**: the change in those lines. Arrears and credits are their own part, so they are never counted as use.
9. **Not explained** = the change in the amount payable minus 1–8. Always shown; its reason is never guessed.

Rounding is half away from zero, once in step 1 and once in Q; the other parts are differences, so the nine parts always
add up exactly to the change (tested on 400 synthetic bill pairs). Without an energy line on both bills, or without units
(or with 0 units on the earlier bill), the rupees are not split: the whole change is "not explained" and only the units
and days are explained, and the page says so.

**Notes and "worth checking".** Worth checking only for decisions 3, 3a and 3b: a large use change, 3 or more days
difference, an estimated reading, a missing reading, a different starting reading from the last month's bill, and your
own reading more than 5 units from the bill's reading on the same date. Everything else is information with a simple
next step: first bill, missing months, a meter replacement (in this bill or the earlier one), a corrected own reading,
an own reading up to 5 units from the bill's, arrears, credits, charges not entered, a charge on
only one bill, a different slab, above the 200-unit protected or 100-unit lifeline limit, a new approved tariff, a
different tariff category. No appliance is named; nobody is accused of theft or of a faulty meter (tested).

### Worked example 1 (check by hand)

Previous bill (November): 300 units over 30 days; energy Rs 9,000, fixed Rs 200, fuel adjustment Rs 600, taxes
Rs 1,500, TV fee Rs 35; payable Rs 11,335. This bill (December): 363 units over 33 days; energy Rs 11,616, fixed Rs 200,
fuel adjustment Rs 726, quarterly adjustment Rs 100, taxes Rs 1,900, TV fee Rs 35, arrears Rs 500; payable Rs 15,102.

- Units per day: 300 ÷ 30 = 10, then 363 ÷ 33 = 11: **+10%**, so use alone is not worth checking. 3 more days: **worth checking**.
- Units: +63 = 30 from the 3 extra days (10 a day × 3) + 33 from using 1 more a day (1 × 33).
- Q = 9,000 × 363 ÷ 300 = Rs 10,890.
- Billing days = 9,000 × 3 ÷ 30 = **Rs 900**. Units = 10,890 − 9,000 − 900 = **Rs 990**. Slab or rate = 11,616 − 10,890 = **Rs 726**.
- Adjustments = (726 + 100) − 600 = **Rs 226**. Taxes = 1,900 − 1,500 = **Rs 400**. Arrears = **Rs 500**. Fixed and other = 0.
- Total change = 15,102 − 11,335 = Rs 3,767. Parts 1–8 = 3,742, so **not explained = Rs 25**.

### Worked example 2 (check by hand)

Previous bill (October): 240 units over 30 days, payable Rs 7,000. This bill (November): 330 units over 30 days, payable
Rs 10,500, the bill says the reading was estimated. No charge lines were entered on either bill.

- Units per day: 8, then 11: (11 − 8) ÷ 8 = 37.5%, shown as **+38%**; units +90 (all from more use, 0 from days). Both
  limits are passed: **worth checking**. The estimated reading: **worth checking**.
- No energy lines: the rupees are not split. **Not explained = Rs 3,500**, and the page says only units and days are
  explained.

Both examples are unit tests (`tests/unit/domain/investigator.test.ts`); example 2 is also an end-to-end test on desktop
and phone.
