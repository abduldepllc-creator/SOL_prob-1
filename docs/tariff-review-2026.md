# Tariff data review: residential, 2026 (Phase 3, Step 2)

**Status (round 5, 2026-12-24): PARTLY APPROVED AND LOADED.** The owner approved V1 and V2 (all residential rows),
FFCA 2.86, QTA 1.1948 and QTA 0.5194 "on the condition that each row is verified in the official document", plus the
18% sales tax line (not for TESCO) and the income tax s.235 note. Each loaded row was re-read by the agent from the page
image; rows that could not be read exactly were **not loaded**. The record is in §0e. This approval replaces the empty
"Checked by owner" column: for the rows listed in §0e as loaded, read it as **"approved by owner via prompt, verified by
agent", 2026-12-24**. Everything else in this document (V3, DSS, electricity duty, PTV fee, further tax, peak hours,
minimum charges) is still draft and not loaded.

Earlier status lines, kept for history:
**Step 2 review (2026-12-24): approved to continue; real rates NOT approved.** The owner's decisions are in §0,
the extra research pass (Part A) in §0b.
**Round 3 (2026-12-24): OWNER RATE CHECK NOT DONE.** Step 3 (loading real rates) was skipped. The Step 1 answers are in
§0c, the proposal for the missing charges in §11.
**Round 4 (2026-12-24): OWNER RATE CHECK NOT DONE.** Real rates were not loaded. Step 1 answers (K-Electric, partly covered
cycles, V3 still draft) are in §0d; the forecast and unit budget are described in [forecast.md](forecast.md). No rate from this document is loaded anywhere: the database tables
exist but are empty, and local development uses obviously synthetic rates.
Every row carries an empty "Checked by owner" column. Rates read from scanned pages count as draft OCR output, even where the scan is clear.

- Rates last checked: **2026-12-24**.
- Scope: residential (tariff A-1) only, for tariffs in force from **1 January 2026**. Earlier periods are *unavailable*.
- Not covered, and the app shows **no estimate** for them: prepaid residential, temporary residential (E-1(i)), net-metered connections, and units billed under the Incremental Consumption Package.
- Only official documents were used: NEPRA decisions, gazette S.R.O.s and FBR law texts. No figure comes from news reports or from memory.

---

## 0. Owner decisions (Step 2 review, 2026-12-24)

| # | Topic | Decision | How the app applies it |
|---|---|---|---|
| 1 | V2 start date | Agreed: unknown. | Any reading period touching February 2026 is estimated under **each** version (V1 and V2), shown side by side, never blended. Later periods use V2. |
| 2 | The two inferences (unprotected = all units at the slab rate; fixed charge of the slab the total falls in) | Accepted provisionally. | Labelled **"derived rule"**, not "verified" (`whole_slab_unprotected`, `fixed_charge_slab_by_total`). §0b adds supporting official wording (CSM §6.1.1.1(c)). |
| 3 | Sales tax | Main figure stays "Estimated charges before taxes". | "Estimated sales tax on the charges shown" is a **separate line** below it. **No sales tax line for TESCO** until its exemption is confirmed. **Rupee budgets stay off** until the debt service surcharge, electricity duty and PTV fee are each confirmed as charged or not charged. |
| 4 | Time of use | Estimates allowed where peak and off-peak are read separately. | MDI missing: fixed charge on 50% of sanctioned load, labelled **"at least"**. **No peak-hour advice** until hours are confirmed by the owner (§0b now has them from the notices). |
| 5 | Earlier 2026 adjustments | Not transcribed now. | Shown as **"not included"** (not "not yet known"). Backtests compare **energy and fixed charges only**. |
| — | QTA Q3 | Include. | Label: **gazette notice found: S.R.O. 2356(I)/2026** (§0b), replacing "NEPRA decision, gazette notice not found". |
| — | Further tax, debt service surcharge | — | Listed as **"not included, unconfirmed"**, never as zero. |
| — | Income tax s.235 | Not calculated while the bill total is incomplete. | A neutral note when the estimate is near or above Rs 25,000 (threshold comes from the approved tax rule, not from code). |
| — | 5 kW and above without ToU readings | No rupee estimate until the rule is confirmed. | Engine reason `needs_time_of_use_readings`. |
| — | Protected / lifeline status | The user confirms it from their bill. | Stored per connection (`residential_status`); never decided from history. |

---

## 0b. Part A: extra research pass (2026-12-24)

Sources added (all official; links checked 2026-12-24):

| Key | Document | Number and date | Link |
|---|---|---|---|
| S41–S51 | XWDISCO notifications, uniform tariff CY2026: 41 FESCO, 42 GEPCO, **43 HAZECO**, 44 HESCO, 45 IESCO, 46 LESCO, 47 MEPCO, 48 PESCO, 49 QESCO, 50 SEPCO, **51 TESCO** (52 K-Electric) | S.R.O. 41–51(I)/2026, 13-01-2026 | `https://nepra.org.pk/tariff/Tariff/Notifications/2026/01%20Jan/S.R.O.%20NN%281%292026%20dated%2013.01.2026.pdf` (NN = 41…51) |
| S2356 | QTA Q3 CY2026, gazette notification | S.R.O. 2356(I)/2026, 09-12-2026 | [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/12%20Dec/SRO%202356%28I%29-2026%20Dated%2009-12-2026.pdf) |
| CSM | NEPRA Consumer Service Manual (revised) | 26-11-2025 | [PDF](https://nepra.org.pk/Legislation/7-Manuals/2025/CONSUMER%20SERVICE%20MANUAL%20%28CSM%29%20REVISED%202025.pdf) |
| KE-TS | K-Electric "Tariff structure" page (KE-published schedule) | current to S.R.O. 2356 | [page](https://ke.com.pk/tariff-structure/) |
| S1643 | NEPRA notification on the KE MYT review; para 3: KE consumers "will be charged tariff as applicable to consumers of XWAPDA DISCOs" | S.R.O. 1643(I)/2026, 23-09-2026 | [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/09%20Sep/SRO%201643(I)-2026%20Dated%2023-09-2026.PDF) |
| S2100 | Semi-annual review of the industrial/agricultural incremental package (no residential rates) | S.R.O. 2100(I)/2026, 12-11-2026 | [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/11%20Nov/SRO%202100(I)-2026%20Dated%2012-11-2026.pdf) |
| MoE-ICP | Ministry of Energy letter on the incremental package: "Quarterly Tariff Adjustments (QTAs), Debt Service Surcharge (DSS) and negative FCAs shall not be applicable on incremental consumption" | No. TARIFF/INCREMENTAL CONSUMPTION PACKAGE-2025, Nov 2025 | [PDF](https://nepra.org.pk/Admission%20Notices/2025/11%20Nov/D-13329%2006-11-2025%20MOE.pdf) |
| PD-FAQ | Ministry of Energy (Power Division) FAQ page "What taxes are charged in Electricity bills?" — **undated**, and states GST at 17% (outdated) | — | [page](https://power.gov.pk/Detail/YThmNWQ5OGQtZGY5NC00NDk0LTgzN2MtZThhZTEzMTY5NTg2) |

Findings:

| Item | Finding (exact wording where quoted) | Source, PDF page | Confidence | Changes |
|---|---|---|---|---|
| Other V1 notices (S41–45, 47, 49–51) | Page 1 of each: same wording, *"come into force on and from the 1st day of January, 2026"*. Annex-A-1 is PDF page 16 in all ten XWDISCO notices; the residential columns match S46 (cropped and compared). | S41–S51 p1, p16 | clear (p1); hard to read (p16, as S46) | §2 V1 row: mapping now confirmed |
| **Lifeline eligibility** | *"'Life Line Consumer' means those residential consumers having single phase electric connection with a sanctioned load up to 1 kW. The lifeline consumers to include residential Non-Time of Use (Non-ToU) consumers having maximum of last twelve months and current month's consumption ≤100 units; two rates for ≤ 50 and ≤100 units will continue."* | S46 Annex-V Part-II A-1, p44 (same text OCR'd in all 11 XWDISCO notices) | clear | §4 row "Lifeline eligibility": found. App: user still confirms; the engine refuses lifeline above 100 units, on three-phase or above 1 kW |
| **Protected eligibility** | *"'Protected consumers' mean Non-ToU residential consumers consuming ≤ 200 kWh per month consistently for the past 6 months. Residential Non-ToU consumers not falling under the protected category would be categorized under 'Un-protected consumer category'."* | S46 p44 (all 11) | clear | §4 row found. App: user still confirms (as decided); engine refuses protected above 200 units in the period |
| **Peak hours (XWDISCOs)** | Dec–Feb 5 PM–9 PM; Mar–May 6 PM–10 PM; Jun–Aug 7 PM–11 PM; Sep–Nov 6 PM–10 PM; off-peak the remaining 20 hours; *"To be duly adjusted in case of day light time saving"*. | Annex-V Part-I item 10: S41 p43, S42 p125, S43 p104, S44 p100, S45 p43, S46 p43, S47 p136, S48 p143, S49 p102, S50 p104, S51 p108 | clear (all 11 read by eye or OCR) | §4 row found. **Still no advice in the app** until the owner confirms |
| Peak hours (K-Electric) | April–October 6:30 PM–10:30 PM; November–March 6:00 PM–10:00 PM. | KE-TS | clear; differs from XWDISCOs | KE only |
| **Billing period / long periods** | Annex-V Part-I 1: *"'Month or Billing Period' … means a billing month of 31 days or less reckoned from the date of last meter reading. If, for any reason, the scheduled reading period of a consumer exceeds the number of days in a calendar month, the total consumption should be prorated to match the number of days in that calendar month for determining the applicable slab rate and same be used for actual billing purpose."* CSM §6.1.1.1: *"if billing cycle exceeds beyond the defined billing period then pro-rata billing be carried out"*; its examples normalise to **30 days** (54/33×30 = 49; 309/33×30 = 281), carry the excess forward (§6.1.1.2, shown separately on the bill) and keep the lifeline/protected status. | S46 p42; CSM p45 | clear | Engine: pro-rate to the **days of the billing month** (Annex-V wording), rest carried forward, labelled derived rule. **Owner to choose: billing-month days or CSM's 30.** |
| Unprotected slab method (support for inference 1) | CSM §6.1.1.1(c) "Lower to Higher Slab": *"First 281 units will be charged as per (201-300) slab rate"*. | CSM p45 | clear | Still a derived rule (it is an example, not a rule) |
| Billing demand (general) | *"'Billing Demand' means the 25% of the sanction load or Actual maximum demand recorded in a month, whichever is higher"* (V1 general definition). V2's specific note (50% for ToU domestic, §4) is the later, specific rule. | S46 p42 | clear | ToU uses V2's 50% from the tariff data |
| Short periods, mid-cycle change, rounding | Short periods: covered by "31 days or less" (billed as read; no pro-rating). Mid-cycle rate change: **no rule found**. Rounding of units, kW or rupees: **no rule found**. Tariff category change: CSM §2.15 pro-rates after 10 days (a category change, not a rate change). | S46 p42; CSM | — | Both versions shown; rounding labelled derived (exact values, each line rounded to the paisa) |
| **5 kW and above without a ToU meter** | Annex-V A-1: *"All new consumers having sanctioned load 5 kW and above shall be provided T.O.U metering arrangement … All existing consumers having sanctioned load 5 kW and above shall be provided T.O.U metering arrangement and converted to A-1(b) Tariff by the Company."* No rule for billing such a consumer **before** the ToU meter is installed (A-2 has one for commercial; A-1 does not). CSM p32: a notice is issued and a ToU meter installed. | S46 p44; CSM p32 | clear (no residential interim rule) | Remains **no estimate** |
| QTA Q3 gazette | S.R.O. 2356(I)/2026, 09-12-2026: Rs 1.1948/kWh, billing months Dec-2026 to Feb-2027, same exemptions, K-Electric included. | S2356 | clear | §5 label changed |
| Debt service surcharge | The Ministry of Energy confirms a separate DSS exists (it is excluded on incremental-package units). **No notification with rate, dates or exemptions found.** The PD-FAQ lists a "Financing Cost Surcharge … @ Rs.0.43 per kWh … except life line" but is undated and does not call it the DSS. News reports (not used) cite Rs 3.23. | MoE-ICP p1; PD-FAQ | **not found** | stays "not included, unconfirmed" |
| Electricity duty | K-Electric: *"Domestic = 1.5% … of Variable Charges"*. XWDISCOs: PD-FAQ says *"a provincial duty … ranging from 1.0% to 1.5% of Variable Charges"* (undated). No provincial notification found; news reports (not used) say collection through bills ended 01-07-2025. | KE-TS; PD-FAQ | KE: clear (KE schedule); XWDISCO: **unconfirmed** | stays "not included, unconfirmed" everywhere until the owner decides |
| PTV fee | PD-FAQ: *"PTV license fee is being charged @ Rs.35/- for domestic"* (undated). A GEPCO filing mentions S.R.O. 1358(I)/2025, 29-07-2025, on its collection — **not read**. News reports (not used) say it was removed in July 2025. | PD-FAQ | **unconfirmed** (contradictory, undated) | stays "not included, unconfirmed" |
| Further tax | PD-FAQ: 3% on consumers without STRN *"except domestic, agriculture, Bulk consumers and street light connections"* (undated, and the rate differs from the STA's 4%). | PD-FAQ | **unconfirmed** | stays "not included, unconfirmed" |
| Newer rate notices | S1643 and S2100 (Sep and Nov 2026) do not change residential rates. No notice after S279 changing residential base rates was found. | S1643, S2100 | clear | V2 remains open-ended |

**Changed table rows (versus the Step 2 draft):** §2 V1 row (company mapping confirmed); §3 HAZECO/TESCO note (S.R.O. numbers now known: 43 and 51); §4 rows "Unprotected: no slab benefit" and "Which slab's fixed charge applies" (now *derived rule*), "Protected eligibility", "Lifeline eligibility", "ToU peak and off-peak hours", "Rounding", "Mid-cycle tariff change" (findings above); §5 QTA Q3 (gazette found), earlier adjustments ("not included"), DSS; §6 electricity duty and PTV fee rows; §9 replaced by the data model as built; §10 answered.

---

## 0c. Round 3: Step 1 answers (2026-12-24)

No rate was loaded. Everything below is documentation, the data model and the engine; the app still runs on synthetic rates.

### 1. Annex-B-1

**What it is.** The residential (A-1) schedule of the uniform tariff **without the prior year adjustment (PYA)**. Its heading
reads *"Schedule of electricity tariffs: national average uniform determined tariff without PYA along with GoP applicable
tariff"*; Annex-A-1's reads *"… with PYA …"*. Pages: V1 copy S46 p16 (A-1) and p19 (B-1); V2 copy S279 p15 (A-1) and
p18–19 (B-1).

**When and for whom.** D0112 para 26 (S46 p13; S52 p13), decision of 12-01-2026:

> *"the Authority has determined uniform tariff … attached herewith as Annex-A & A-1. The Uniform Tariff so determined by
> the Authority includes impact of PYA of Rs.71.572 billion, to be passed on in a period of twelve months from the date of
> notification of the instant decision, Therefore, after a period of one year from the date of notification of the instant
> decision, the uniform tariff after excluding the impact of PYA is attached herewith as Annex-B & B-1, which would become
> applicable, For K-Electric, the applicable uniform tariff is attached as Annex-C."*

- "The instant decision" is D0112, notified by S.R.O. 41–52(I)/2026 on **13-01-2026**. So B-1 applies from **about
  13-01-2027**. Whether that is 13 or 14 January, and whether DISCOs apply it by reading day or by billing month, is not stated.
- It covers residential consumers of the **11 XWDISCOs** (A-1 is their uniform schedule). K-Electric gets Annex-C, and no
  "without PYA" schedule for K-Electric was found.
- S.R.O. 279 does not restate the timing. Its decision (S279 p12–13) says *"Annex-II & III of all XWDISCOs, issued vide
  decision dated 07.01.2026, and Annex-A, A-I, B, B-I and C issued vide decision dated 12.01.2026 have been revised"* and
  *"The revised Annex-II & III of all XWDISCOs, and Annex-A, A-1, B, B-1 and C are attached herewith."* So the B-1 that would
  apply is **S279's revised B-1** (p18–19), with D0112's timing.

**How its rates differ from V2 (S279 p15 against p18).**
- The **GoP applicable** column (what consumers pay) **looks the same** in every residential row: 3.95, 7.74, 10.54, 13.01,
  22.44, 28.91, 33.10, 36.46, 38.95, 40.22, 41.85, 47.20; ToU 46.85 / 34.53; prepaid 42.13.
- The **fixed charges** look the same too: 200, 300, 275, 300, 350, 400, 500, 675, 675, 675; ToU 675.
- The **minimum charges** (Rs 75 / Rs 150) look the same.
- Only NEPRA's **"determined"** column changes, for example lifeline up to 50 units: 36.13 (A-1) and 35.42 (B-1). That column
  is not billed.
- One note differs. A-1's *"For the month of February 2026, for TOU domestic consumers, where MDI is not available, fixed
  charges shall be applicable based on 50% of the sanctioned load"* is not in B-1.
- The scan is blurred, so this is a visual comparison only (**hard to read**). OCR could not read these pages.

**Decision recorded (no rate loaded).**
- V2 gets an end date: `effective_to` = **13-01-2027**, derived.
- B-1 becomes its own version, **V3** (§2, §3e). It cites a different source annex and must be approved row by row.
- V3 is stored from 13-01-2027 with an **uncertain start until 01-02-2027**, so any period touching that window is shown under
  both V2 and V3 (see item 2). If the GoP rates really are identical, the two estimates agree.
- **CY2027 rebasing:** no notification was found as of 24-12-2026. If it comes, it may replace both V2 and V3.

### 2. February 2026: storing V1 and V2 without overlap, while showing both

Approved versions of one provider and category still **never overlap** (`tariff_versions_no_overlapping_approved`).

- Migration 0016 adds `tariff_versions.effective_from_uncertain_until`. A version with no stated start date is stored from the
  earliest day it can have started, and this column closes the window in which its true start lies.
- **V1** is stored [01-01-2026, 01-02-2026).
- **V2** is stored [01-02-2026, 13-01-2027), `effective_from_basis = derived`, uncertain until 01-03-2026.
- The engine estimates under the versions in force on the period's days. When the period's days **or its billing month**
  touch an uncertain window, it adds the version that ended where the window starts.
- Each version gets its own estimate, labelled "In force in this period" or "Shown because the start date is uncertain". A
  note explains the window. Estimates are **never blended**.
- Reading days are [start reading date, end reading date): the end reading is taken on the end date.

Tests (synthetic data with the same dates, `tests/unit/domain/tariff-estimate.test.ts`):

| Cycle | Billing month | Shown under |
|---|---|---|
| entirely inside February (02-02 → 02-28) | 2026-03 | A (start uncertain) and B (in force) |
| starts in January (01-15 → 02-14) | 2026-02 | A and B (both in force) |
| ends in March (02-20 → 03-20) | 2026-03 | A (start uncertain) and B (in force) |
| January, billed in February (01-01 → 01-31) | 2026-02 | A (in force) and B (start uncertain) |
| January, billed in January (01-01 → 02-01) | 2026-01 | A only |
| after the window (03-01 → 03-31) | 2026-04 | B only |

The E2E test runs the January–February case on desktop and mobile.

### 3. A cycle that crosses a tariff's end date with no approved successor

Old rates are **never** used for days past a version's end.

- The engine works out which days approved versions cover. If **no day** is covered, there is no estimate (`no_approved_tariff`).
- Otherwise the estimate is the **covered days' share** (derived rule `partial_coverage`):
  - the slab comes from the whole period's units;
  - each line (energy, fixed charge, adjustment, minimum top-up) is multiplied by covered days ÷ period days;
  - sales tax is calculated on that reduced figure.
- The screen labels the main figure "for DATE – DATE only".
- The missing dates are listed under **Not included**, with an approximate share of the units, for example *"Usage from
  2027-01-13 to 2027-01-22 (10 days, about 50 units)"*.
- Gaps at the start are handled the same way (a period starting before 01-01-2026).

### 4. "All ten" notices

S.R.O. 41–51 are **eleven** XWDISCO notices. In Step 2, S.R.O. 46 (LESCO) was the reference, read directly. The other **ten**
(41–45, 47–51) were compared **against it**, so no notice was skipped. S.R.O. 46 itself had not been part of a side-by-side
comparison.

It now has been. The Annex-A-1 residential block (PDF p16) of all 11 notices was cropped at the same position and compared
side by side. In every one, as far as the scans can be read, these are identical:
- the fixed charges (200 / 400 / 600 / 800 / 1,000 per month from 301 units; ToU 1,000);
- the determined column (36.13 …);
- the GoP applicable column (3.95, 7.74, 10.54, 13.01, 22.44, 28.91, 33.10, 37.99, 40.20, 41.62, 42.76, 47.69; ToU 46.85 / 40.53;
  prepaid 48.12);
- the Rs 75 / 150 minimum charge.

### 5. Peak hours

- **S.R.O. 52 (K-Electric, 22 pages)** was OCR'd in full. It prints peak and off-peak **rates** but **no peak hours**; it has no
  Annex-V terms. K-Electric's hours therefore remain from **K-Electric's published tariff-structure page** (an allowed source:
  a KE-published schedule): April–October 6:30–10:30 PM, November–March 6:00–10:00 PM.
- The XWDISCO hours are the Annex-V hours of all 11 notices (§0b).
- Hours are stored per version in `tariff_peak_periods` (migration 0016). Each row has its own source, because KE's hours do
  not come from the notification.
- They are shown on the Tariffs page as **sourced information only**: *"Shown as printed in the source, for information only."*
  There is no advice about shifting usage.
- None are loaded yet; they go in with the rates.

### 6. TESCO and the Finance Act 2026 (checked once)

- The tribal-areas exemption is **Sixth Schedule, Table-1, serial 154** of the Sales Tax Act: *"Supplies of electricity, as made
  from the day of assent to the Constitution (Twenty-fifth Amendment) Act, 2018, till [30th June, 2026], to all residential and
  commercial consumers in tribal areas …"*. The date was set by the Finance Act 2025.
- The **Finance Act 2026** (Gazette of Pakistan, Extra., 26-06-2026, p551–553;
  [PDF](https://download1.fbr.gov.pk/Docs/20266291261044366FinanceAct2026.pdf)) amends Sixth Schedule Table-1 serials **27A, 32,
  157** ("2026" → "2027", an electric-vehicle entry), **181, 181A and 182–185**, and Table-3. It does **not** amend serial 154.
- FBR's consolidated Sales Tax Act, *"As amended up to 30th June, 2026"* with the Finance Act 2026 changes in red, still reads
  "till 30th June, 2026".
- **Finding:** the Finance Act 2026 does not extend the exemption. Whether another instrument did (an S.R.O. under s.13, or a
  later ordinance) was not checked.
- **Unchanged, as decided:** no sales tax line for TESCO. Owner to decide (§10).

### 7. Decisions applied in the engine

| Decision | How it works now |
|---|---|
| Long billing periods | Units are still pro-rated to the **days of the billing month** (derived rule). When the Consumer Service Manual's 30-day method gives a different total or slab, a note shows both figures, e.g. *"… use 30 days instead: that bills 281 units and gives Rs 2,287.50 before taxes instead of Rs 2,355.00. Your bill may differ."* (synthetic figures). |
| Protected above 200 units | No refusal. The estimate uses **unprotected** rates, derived rule `protected_above_limit`, with the explanation: protected is defined as up to 200 units a month, so this period is priced as unprotected, and the bill may differ. |
| Peak hours | Display only (item 5). |
| DSS, electricity duty, PTV fee, further tax | Still "not included, unconfirmed". Rupee budgets stay off. |
| TESCO | Still no sales tax line (item 6). |

---

## 0d. Round 4: Step 1 answers (2026-12-24)

**OWNER RATE CHECK: NOT DONE.** Step 2 (loading real rates) was skipped again. No rate is loaded anywhere; the worked-example
tests stay skipped. The app still runs on synthetic rates.

### 1. K-Electric and the 13-01-2027 end date

- Annex-B-1 is in the XWDISCO notifications only. D0112 para 26 gives K-Electric its own Annex-C, and no official source
  found gives K-Electric a PYA-removal date.
- **Stored:** V2 for K-Electric has **no end date** (`effective_to` null, "to open"). V2 ends on 13-01-2027 (derived)
  for the eleven XWDISCOs only, where V3 follows.
- The synthetic data mirrors this (`K_ELECTRIC_PROVIDER_ID`, `XWDISCO_V2_END` in `src/data/mock/synthetic-tariffs.ts`).
- **Tests** (`tests/unit/domain/tariff-estimate.test.ts`, "K-Electric"): a K-Electric cycle from 24-12-2026 to
  23-01-2027 is fully covered by V2 with no gap; the same dates for LESCO show the uncovered days after 13-01-2027;
  every XWDISCO's V2 ends on 13-01-2027.
- Noted for the owner, nothing changed: S.R.O. 1643(I)/2026 (23-09-2026) para 3 says K-Electric consumers "will be
  charged tariff as applicable to consumers of XWAPDA DISCOs". It names neither Annex-B-1 nor a date.

### 2. Partly covered cycles

- Rule (unchanged, now tested): the slab and the protected status come from the **whole cycle's** units; each line is
  then reduced to the covered days (× covered days ÷ cycle days).
- Tests: a 28-day cycle with 8 days covered.
  - 210 units: priced at the 201–300 slab and reduced (energy Rs 420.00), not at the lower slab the covered
    60 units alone would reach.
  - Protected with 210 units: unprotected for the whole cycle, even though the covered share is under 200.
  - Protected with 190 units: stays protected.

### 3. Identical results under two versions

- When two versions give identical lines, totals, rate class, units and sales tax, **one card** is shown, headed with
  both versions, with a note: *"… P and X give the same lines and total for it, so one estimate is shown."*
- Two cards are shown only when the results differ. Tests cover both cases.

### 4. V3 (Annex-B-1) stays draft

- "Same as V2 as far as the blurred scan shows" is not enough. V3 is not approved and its rows stay "hard to read".
- **One search for a clearer official copy:** NEPRA's own copy of the 11-02-2026 decision
  ([PDF](https://nepra.org.pk/tariff/Tariff/Ex-WAPDA%20DISCOS/2026/TRF-100%20XWDISCOS%20AND%20KE%20RATIONALIZATION%20OF%20TARIFF%2011-02-2026%202935-57.pdf)),
  Annex-B-1 on its page 17. It is about twice the resolution of the S.R.O. 279 scan, but the bold print still bleeds:
  - 3.95 can be read as "2.96", and 10.54 as "16.64";
  - the protected 1–100 fixed charge can be read as 200 or 280.
- So V3 cannot be checked from either copy. The owner needs a clean copy (e.g. a text PDF from NEPRA or the Gazette)
  to check each row.

### 5. Demo data and date format

- Demo "Home (Demo)": 4 kW, unprotected (confirmed), and its bills' registers now follow its meter readings (including
  the replaced meter, which starts from 0). A test checks that every demo bill agrees with the readings
  (`tests/unit/data/demo-seed.test.ts`).
- Dates in the uncertain-start note, the uncovered-days label and the "no approved tariff" message now read
  "1 Feb 2026", like the rest of the screen.

### 6. Forecast and unit budget (Steps 3 and 4)

Built. The method, the minimum data and the backtest are in [forecast.md](forecast.md). Units only: rupee budgets stay off.

---

## 0e. Round 5: owner approval, verification and loading (2026-12-24)

**Approval (owner, via prompt):** V1 and V2, all residential rows; FFCA 2.86 and QTA 1.1948 (billed Dec-2026 to Feb-2027);
QTA 0.5194 (billed Sep to Nov 2026); on the condition that each row is verified in the official document. In answer to
questions in the same round: sales tax 18% (no line for TESCO) and the income tax s.235 note — **approved**. Not approved:
V3, DSS, electricity duty, PTV fee, further tax.

**Recorded as:** `approved_by = "approved by owner via prompt, verified by agent"`, `approved_at = 2026-12-24`, on every
loaded version, adjustment and tax rule, each with its own source (title, URL, number, date, checked 2026-12-24).

**Loaded:** migration `20261226000200_approved_tariffs_2026.sql` (generated from `src/data/reference/approved-tariffs.ts`
and checked against it by a test). The engine changes, the replacement procedure and the saved next reading date are in
migration `20261226000100_tariff_replacement_and_next_reading_dates.sql`.

### What was verified, page by page (read from the rendered page image)

| Rows | Document and page | Result | Loaded? |
|---|---|---|---|
| V1, K-Electric, 12 non-ToU rows + ToU (peak 46.85, off-peak 40.53, fixed Rs 1,000/month) | D0112 (NEPRA decision 12-01-2026) Annex-C p19; S.R.O. 52(I)/2026 Annex-C p21 | both clear and identical | **yes** |
| V1, 11 XWDISCOs, 12 non-ToU rows | D1102 (NEPRA decision 11-02-2026) p8, "Before/After" table, "Before" column (the V1 rates) | clear | **yes** |
| V1, 11 XWDISCOs, ToU fixed charge Rs 1,000/month | D1102 p8 | clear | — (rows not loaded, see next line) |
| V1, 11 XWDISCOs, ToU peak and off-peak rates | Annex-A-1 in D0112 p14 and in all 11 XWDISCO S.R.O.s (41–51, p16): 13 copies | **unreadable in every copy** (peak reads as 46.86 or 46.88, off-peak as 40.63 or 40.53) | **no**: V1 ToU for XWDISCOs is refused ("tariff incomplete") |
| V1 start date 01-01-2026, uniform across the country | D0112 paras 8, 11(d), 27 | clear | yes |
| V2, all 12 providers, 12 non-ToU rows + ToU (peak 46.85, off-peak 34.53, fixed Rs 675/kW on the higher of 50% of sanctioned load and MDI) | D1102 para 10 p5 ("GoP Applicable Uniform" table), notes 1–2; paras 21–22; D1102 Annex-C p19; S.R.O. 279(I)/2026 Annex-C p20 | readable, all copies identical | **yes** |
| Minimum monthly charge (Rs 75 single phase / Rs 150 three phase) | D0112 p14 and S.R.O. 279 p15 footnotes | **blurred** ("75" could be "76"); KE Annex-C has none | **no**: null; estimates list it as "not included" where it would apply |
| FFCA 2.86, billed Dec-2026 to Feb-2027 | S.R.O. 2353(I)/2026 p14 para 33(i) | clear | **yes**, as two rows (see exemptions) |
| FFCA exemptions | S.R.O. 2353 names **none**. DFCA10 (NEPRA FCA decision for October 2026, 08-12-2026) para 31(c) and its notification para 4(c): the FFCA **for the December 2026 billing month** applies to all consumers "except lifeline consumers, Electric Vehicle Charging Stations (EVCS) and pre-paid electricity consumers"; para 31(d): applies to the incremental package | clear | Dec-2026: exempt lifeline, prepaid, EV charging. **Jan–Feb 2027: unconfirmed** for those groups (the FCA decisions for those months are not issued yet) |
| QTA 1.1948, billed Dec-2026 to Feb-2027 | S.R.O. 2356(I)/2026 p1 paras 2–3 | clear; exempt lifeline, incremental package, prepaid; KE included | **yes** |
| QTA 0.5194, billed Sep to Nov 2026 | S.R.O. 1501(I)/2026 p1 paras 2–3 | clear; same exemptions; KE included | **yes** |
| Sales tax 18% | Sales Tax Act s.3(1) "[eighteen] per cent"; footnote 142 (Finance (Supplementary) Act, 2023) | clear | **yes**, from 2026-01-01, not for TESCO |
| Income tax s.235 note | ITO First Schedule Part IV: 0% below Rs 25,000; 7.5% at Rs 25,000 or more | clear (text as amended to 30-06-2026) | **yes**, as a note only, from 2026-07-01 |

### Not loaded (and what the app does instead)

| Item | Why | App behaviour |
|---|---|---|
| V1 ToU energy rates, 11 XWDISCOs | Annex-A-1 cells unreadable in all 13 copies | No estimate for a ToU period under V1 at an XWDISCO ("tariff incomplete"). K-Electric V1 ToU works. |
| Minimum monthly charges (all versions) | Footnote blurred | Listed as "not included" where it would apply (no fixed charge applies, e.g. lifeline). |
| V3 (Annex-B-1, from about 13-01-2027) | Not approved; copies blurred | XWDISCO cycles past 13-01-2027 show the partial-coverage message (tested). K-Electric's V2 has no end date. |
| DSS, electricity duty, PTV fee, further tax | Not approved | Listed as "not included, unconfirmed". Rupee budgets stay off. |
| Peak hours | Not in the approved list | Not shown on the Tariffs page. |

### Worked examples

All seven worked-example tests run on the loaded rows and pass with the totals in §7, unchanged. One example ("B under V1")
first failed: its reading period (24 Dec 2025 – 24 Jan 2026) started before V1, so 8 days were not covered and the result
was 10,013.54, not 13,496.50. **Owner decision:** change only its period to 1–31 January 2026 (total unchanged, now
passes), and add a separate test showing the December-start period gives 10,013.54 with the 8 days listed as not
included.

### Behaviour changes that came with the real rows

- **Minimum charge:** now applies to every non-ToU class where no fixed charge applies (lifeline included, as the rule is
  worded). Because no amount is verified, it is listed as "not included" instead of refusing the estimate.
- **Unconfirmed exemptions:** an adjustment can name groups for which no official source settles whether they pay. Those
  connections are not charged it, and the estimate lists it as "not included" with the reason.
- **Local development:** the mock adapter now serves these approved rows by default (`MOCK_TARIFF_DATA=approved`); unit
  tests pin the synthetic rows.

### NEPRA check for newer notices (once, 2026-12-24)

NEPRA's notification folders refused automated access (HTTP 403); the 2027 XWDISCO folder does not exist (404). Search
results (news, not used as sources) report the CY2027 rebasing hearing and DISCO requests, but **no notified CY2027 tariff**
was found. Nothing was loaded from this check. A person should look at NEPRA's notifications page in a browser in
mid-January 2027 and follow [tariff-update.md](tariff-update.md).

---

## 0e-2. Round 6 follow-up (2026-12-24)

### Lifeline FFCA in December 2026: the exact official source

The owner asked for the exact official source of the December exemption, since S.R.O. 2353(I)/2026 sets one FFCA for
all three months and names no exemption. There is one, and it is about the FFCA itself, for December only. Read again from
the page images:

- **S.R.O. 2354(I)/2026, 08-12-2026** (NEPRA gazette notification of the FCA for October 2026; the S.R.O. number is
  handwritten). Para 4: *"Accordingly, the FFCA of Rs.2.86/kWh, as approved by the Authority shall be applicable to
  consumers of XWDISCOs and K-Electric on the units billed during billing month of **December 2026**, as follows: … c.
  Shall be applicable to all the consumer categories of KE and XWDISCOs, except lifeline consumers, Electric Vehicle
  Charging Stations (EVCS) and pre-paid electricity consumers of all categories who opted for pre-paid tariff."*
- The same words are in NEPRA's decision on the FCA for October 2026 (08-12-2026), para 31 and 31(c), page 9 of 10.
  Both are in the PDF recorded as source DFCA10 (the notification is its page 18).

**Result:** no change. December 2026: lifeline, prepaid and EV charging are exempt (source above). January and February
2027: "not included, unconfirmed" for those groups until NEPRA's FCA decisions for November and December 2026 (billed in
January and February) say who pays. No row was changed, so no migration was needed.

### Karachi municipal charge (MUCT): recorded, not calculated

Source: K-Electric FAQs, section "Municipal Utility Charges and Taxes (MUCT)", [ke.com.pk/faqs](https://ke.com.pk/faqs/),
read 2026-12-24 (as text; the KMC resolution itself is shown there only as images and was not read). Collected by
K-Electric as agent for the **Karachi Metropolitan Corporation (KMC)**, from the August 2024 bills. Legal basis named: KMC
resolution no. 51 dated 11-06-2024; Sindh Local Government Act 2013 ss. 96, 100, 138; KMC (Collection of Municipal Utility
Charges and Taxes) Rules 2022.

| Residential units | Rs (as listed; the page does not state "per month") |
|---|---|
| Up to 50 | 0 (exempted) |
| 51–100 | 0 |
| 101–200 | 20 |
| 201–300 | 40 |
| 301–400 | 100 |
| 401–500 | 125 |
| 501–600 | 150 |
| 601–700 | 175 |
| 700 and above | 300 |

Exempt: **cantonment areas**; K-Electric areas outside KMC (Hub, Uthal, Gharo); agriculture, street lights and bulk
supply. (General: Rs 300; commercial and industrial: Rs 750 from 01-07-2025.)

**App:** listed under "Not included" for K-Electric connections only, with the cantonment note. Not calculated and not
loaded (not approved; the source is a utility FAQ, not the resolution itself).

---

## 0f. Debt service surcharge (DSS): research only, not loaded (2026-12-24)

**Documents found and read:**

| Document | Status | What it says |
|---|---|---|
| NEPRA decision on the Federal Government's motion (XWDISCOs and K-Electric), 06-03-2023, [PDF](https://nepra.org.pk/tariff/Tariff/Ex-WAPDA%20DISCOS/2023/TRF-100%20XWDISCOS%20&%20KE%20REVIEW%20FILED%20BY%20FEDERAL%20GOVT.%2006-03-2023%204258-76.PDF) | **read from the page image** (p8, "Additional Surcharge for PHL Markup") | Applicable w.e.f. 01-03-2023, "shown as a separate head" in bills. XWDISCOs, Rs/kWh, total: **Lifeline: none. Protected (0–200): 0.43** (Mar–Jun 2023, Jul–Oct 2023 and Nov 2023–Jun 2024). Non-protected 0–200 and 201–300: 0.43 to Oct 2023, then 1.43. **Non-protected >300 and ToU: 3.82** (Mar–Jun 2023), then 1.43. K-Electric: same pattern (protected 0.43 throughout; >300 & ToU 3.82, then 1.43). The 0.43 is the pre-existing "Financing Cost surcharge" (p4); the rest is the additional PHL surcharge. |
| S.R.O. 408(I)/2023 | **not found in an official copy.** NEPRA's folders refuse automated access; no gazette copy found | — |
| K-Electric FAQs, [ke.com.pk/faqs](https://ke.com.pk/faqs/) | read (most of the page; the per-category rate schedule is an **image** and was not read) | "Government has applied Additional Surcharge (PHL) on electricity bills across Pakistan" under S.R.O. 293(I)/2023 and S.R.O. 408(I)/2023, "across all categories, except residential life-line consumers"; "Per the S.R.O 408(I)/2023 government has not identified an end date". A search snippet of the same page says Rs 3.23/kWh from 01-07-2023 replaced Rs 3.82; that sentence was not in the part read directly. |

**The 0.43 / 3.23 conflict.** 0.43 is the rate the March 2023 decision sets for **protected** consumers (the old Financing
Cost surcharge, which they kept paying while the additional PHL surcharge was not charged to them). 3.23 is the figure
reported for the period from July 2023 under S.R.O. 408, which replaced the 3.82 / 1.43 schedule. Whether S.R.O. 408 kept
0.43 for protected consumers or charges them 3.23 **cannot be settled without the S.R.O. itself** (or KE's schedule image).

**Answer to the four questions:**

| Group | Rate | Confidence |
|---|---|---|
| Lifeline | not charged | consistent in the March 2023 decision and the KE FAQ |
| Protected | 0.43 (March 2023 decision); under S.R.O. 408: **unknown (0.43 or 3.23)** | not confirmed |
| Unprotected | 3.23 reported from July 2023 under S.R.O. 408 | not confirmed from an official copy |
| ToU | 3.23 reported (grouped with ">300" in 2023) | not confirmed |
| Still in force? | KE FAQ: no end date in S.R.O. 408. Not confirmed by a 2026 official notice; also unknown whether the CY2026 GoP rates (V1/V2) include it or it is still a separate bill line | not confirmed |

**Recommendation: do not approve the DSS yet.** Approve it only after the owner (or anyone in a browser) downloads
S.R.O. 408(I)/2023 from NEPRA's notifications page (July 2023) or the Gazette, and the agent reads each category's rate
from it, plus one 2026 official document showing it is still a separate bill line. Then load it as an adjustment with
per-category rates (lifeline exempt). Until then it stays "not included, unconfirmed".

---

## 1. Sources

| Key | Document | Number and date | Link |
|---|---|---|---|
| S46 | Notification for LESCO: uniform tariff CY2026 | S.R.O. 46(I)/2026, 13-01-2026 | [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/01%20Jan/S.R.O.%2046%281%292026%20dated%2013.01.2026.pdf) |
| S48 | Notification for PESCO: uniform tariff CY2026 | S.R.O. 48(I)/2026, 13-01-2026 | [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/01%20Jan/S.R.O.%2048%281%292026%20dated%2013.01.2026.pdf) |
| S52 | Notification for K-Electric: GoP Applicable Uniform Tariff (Annex-C) | S.R.O. 52(I)/2026, 13-01-2026 | [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/01%20Jan/S.R.O.%2052%281%292026%20dated%2013.01.2026.pdf) |
| D0112 | NEPRA decision on the FG motion (consumer-end tariff). Reproduced inside S46, S48 and S52 | NEPRA/R/ADG(Trf)/TRF-100/1004-23, 12-01-2026 | [PDF](https://nepra.org.pk/tariff/Tariff/Ex-WAPDA%20DISCOS/2026/Decision%20of%20the%20Authority%20Motion%20of%20Federal%20Govt.%201004-23%20dated%2012.01.2026.PDF) |
| S279 | Notification of NEPRA decision 11-02-2026, "Rationalization of tariff of XWDISCOs and K-Electric". Decision reproduced inside | S.R.O. 279(I)/2026, 12-02-2026; decision NEPRA/R/DG(Trf)/TRF-100/2935-57, 11-02-2026 | [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/02%20Feb/S.R.O.%20279%281%292026%20dated%2012-02-2026.pdf) |
| S2353 | FFCA Oct–Dec 2026, notification and decision | S.R.O. 2353(I)/2026, 08-12-2026 | [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/12%20Dec/SRO2353%28I%292026%20FFCA%20XWDISCOs%20Oct-2026%20to%20Dec-2026%20Dated%2008-12-2026.PDF) |
| DFCA10 | NEPRA decision, FCA for October 2026 (sets how the FFCA is applied) | TRF-100, 08-12-2026 | [PDF](https://nepra.org.pk/tariff/Tariff/Ex-WAPDA%20DISCOS/2026/TRF-100%20XWDISCOS%20FCA%20OCT-2026%2008-12-2026%2023131-49.PDF) |
| DQ3 | NEPRA decision, periodic (quarterly) adjustment, Q3 CY2026 | TRF-100, 05-12-2026 | [PDF](https://nepra.org.pk/tariff/Tariff/Ex-WAPDA%20DISCOS/2026/TRF-100%20XWDISCOS%20PERIODIC%20ADJUSTMENT%203rd%20QUARTER%20OF%20CY%202026%2005-12-2026%2022908-25.pdf) |
| S1501 | Quarterly adjustment Q2 CY2026, notification | S.R.O. 1501(I)/2026, 07-09-2026 | [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/09%20Sep/SRO%201501%28I%29-2026%20Dated%2007-09-2026.pdf) |
| STA | Sales Tax Act 1990, FBR consolidated text "amended upto 30-06-2026" | — | [PDF](https://download1.fbr.gov.pk/Docs/20267171373418951SalesTaxAct1990updatedupto30.06.2026.pdf) |
| ITO | Income Tax Ordinance 2001, FBR consolidated text "Amended upto 30.06.2026" | — | [PDF](https://download1.fbr.gov.pk/Docs/2026724177725705IncomeTaxOrdinanace2001.pdf) |

Page numbers below are **PDF page numbers** (1-based), not the printed page numbers.

### How the documents were read

| Document | Form | Method |
|---|---|---|
| S46, S48, S52, S279 | Scanned images. Text layer is only the registrar's watermark. | Pages rendered to images. **Pass 1**: read visually from the rendered image. **Pass 2**: Tesseract OCR (eng, LSTM) on the same crops. Compared. A third reference was the text layer NEPRA's scanner added to D0112. |
| D0112 | Scanned, with a poor embedded OCR text layer | Used only as the third reference. |
| S2353, DFCA10, DQ3, S1501 | Scanned, with a usable embedded OCR text layer | Text layer read, and the operative paragraphs checked by eye. |
| STA, ITO | Real text PDFs | Text extracted. |

---

## 2. How the 13-01-2026 and 12-02-2026 notifications relate

They are **two separate tariff versions**. They are not merged.

| Version | Notified by | NEPRA decision | Effective from | Effective to | What it says |
|---|---|---|---|---|---|
| **V1: CY2026 uniform tariff** | S.R.O. 41(I)–52(I)/2026, 13-01-2026. One per company: 11 XWDISCOs + K-Electric. All twelve were opened (§0b): 41 FESCO, 42 GEPCO, 43 HAZECO, 44 HESCO, 45 IESCO, 46 LESCO, 47 MEPCO, 48 PESCO, 49 QESCO, 50 SEPCO, 51 TESCO, 52 K-Electric. | 12-01-2026 | **01-01-2026**. S46 p1 para 4 and S52 p1 para 4: *"This notification shall come into force on and from the 1st day of January, 2026."* | Replaced by V2 (see the next row). | Residential fixed charges are **Rs per consumer per month**, only above 300 units and for ToU. |
| **V2: rationalization** | S.R.O. 279(I)/2026, 12-02-2026, "in modification of" S.R.O. 41–52(I)/2026 "to the extent of Annex-A-1, Annex-B-1, Annex-A, Annex-B, Annex II & III … and Annex-C" (S279 p1) | 11-02-2026 | **Unclear.** S279 p1: *"the Federal Government is pleased to notify immediately"*. No other date is given. Annex-A-1 (S279 p15) has a note *"For the month of February 2026, for TOU domestic consumers, where MDI is not available…"*, which suggests the February 2026 billing month was billed under V2. **Stored** from 01-02-2026, start uncertain until 01-03-2026 (§0c item 2). | **13-01-2027, derived** (XWDISCOs): Annex-B-1 then applies (§0c item 1). K-Electric: open. | Residential fixed charges become **Rs per kW per month** for every class except lifeline. Variable rates above 300 units and ToU off-peak are reduced. |
| **V3: Annex-B-1, PYA removed** (XWDISCOs only) | S.R.O. 279(I)/2026 Annex-B-1 (p18–19), as revised by the 11-02-2026 decision; timing from D0112 para 26 | 12-01-2026 (timing); 11-02-2026 (rates) | **About 13-01-2027, derived**: "after a period of one year from the date of notification" (13-01-2026). Stored from 13-01-2027, start uncertain until 01-02-2027. | Open, unless CY2027 rebasing replaces it. | GoP applicable residential rates, fixed and minimum charges **look identical** to V2 (§3e). Only the NEPRA determined column and the February-2026 note differ. |

Other dates that may change rates (warnings only, no rates entered):

- **D0112 para 26** (S52 p13): the uniform tariff *"includes impact of PYA … to be passed on in a period of twelve months from the date of notification … after a period of one year … the uniform tariff after excluding the impact of PYA is attached herewith as Annex-B & B-1, which would become applicable."*
  - That is about **13-01-2027**.
  - In the V1 copy, the GoP applicable residential rates in B-1 look the same as in A-1. Only the NEPRA "determined" column changes.
  - Round 3: the V2 copy was compared too. B-1 is recorded as its own version, **V3** (§0c item 1, §3e).
- **CY2027 rebasing:** no official notification yet. The app must warn when a cycle runs past 31-12-2026.

---

## 3. Residential rates

**Class definitions:**

- **Lifeline**: up to 50 units and 51–100 units.
- **Protected**: 1–100 and 101–200 units.
- **Unprotected**: 1–100 … above 700 units.
- **ToU**: only for *"Sanctioned load 5 kW & above"* (A-1 row b).

**Columns:**

- *Fixed* is in the unit stated.
- *Variable* is the "GoP applicable variable charge" (column D of Annex-A-1, or the Annex-C variable column). This is the rate consumers are billed, not the NEPRA "determined" rate.

### 3a. V1, all 11 XWDISCOs (FESCO, GEPCO, HAZECO, HESCO, IESCO, LESCO, MEPCO, PESCO, QESCO, SEPCO, TESCO)

- Source: Annex-A-1, S46 p16, [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/01%20Jan/S.R.O.%2046%281%292026%20dated%2013.01.2026.pdf). The same annex was checked in S52 p16.
- The scan is degraded, so every row is "hard to read". Each value matches the clear K-Electric Annex-C (3b) and the "Before" column of the S279 p9 table. Tesseract could not read this page.
- Effective **01-01-2026**, to **V2 start (unclear, see §2)**.

| Class | Slab or charge | Variable (Rs/kWh) | Fixed | Fixed unit | Confidence | Checked by owner |
|---|---|---|---|---|---|---|
| Lifeline | up to 50 units | 3.95 | — | — | hard to read | |
| Lifeline | 51–100 units | 7.74 | — | — | hard to read | |
| Protected | 1–100 units | 10.54 | — | — | hard to read | |
| Protected | 101–200 units | 13.01 | — | — | hard to read | |
| Unprotected | 1–100 units | 22.44 | — | — | hard to read | |
| Unprotected | 101–200 units | 28.91 | — | — | hard to read | |
| Unprotected | 201–300 units | 33.10 | — | — | hard to read | |
| Unprotected | 301–400 units | 37.99 | 200 | Rs/consumer/month | hard to read | |
| Unprotected | 401–500 units | 40.20 | 400 | Rs/consumer/month | hard to read | |
| Unprotected | 501–600 units | 41.62 | 600 | Rs/consumer/month | hard to read | |
| Unprotected | 601–700 units | 42.76 | 800 | Rs/consumer/month | hard to read | |
| Unprotected | above 700 units | 47.69 | 1,000 | Rs/consumer/month | hard to read | |
| ToU (≥5 kW) | peak | 46.85 | 1,000 | Rs/consumer/month | hard to read | |
| ToU (≥5 kW) | off-peak | 40.53 | (one fixed charge for the connection) | — | hard to read | |

### 3b. V1, K-Electric

- Source: Annex-C, S52 p21, [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/01%20Jan/S.R.O.%2052%281%292026%20dated%2013.01.2026.pdf).
- The page is clear. Effective **01-01-2026** (S52 p1), to V2 start.

| Class | Slab or charge | Variable (Rs/kWh) | Fixed | Fixed unit | Confidence | Checked by owner |
|---|---|---|---|---|---|---|
| Lifeline | up to 50 units | 3.95 | — | — | clear | |
| Lifeline | 50–100 units (as printed) | 7.74 | — | — | clear | |
| Protected | 1–100 units | 10.54 | — | — | clear | |
| Protected | 101–200 units | 13.01 | — | — | clear | |
| Unprotected | 1–100 units | 22.44 | — | — | clear | |
| Unprotected | 101–200 units | 28.91 | — | — | clear | |
| Unprotected | 201–300 units | 33.10 | — | — | clear | |
| Unprotected | 301–400 units | 37.99 | 200 | Rs/Con/M | clear | |
| Unprotected | 401–500 units | 40.20 | 400 | Rs/Con/M | clear | |
| Unprotected | 501–600 units | 41.62 | 600 | Rs/Con/M | clear | |
| Unprotected | 601–700 units | 42.76 | 800 | Rs/Con/M | clear | |
| Unprotected | above 700 units | 47.69 | 1,000 | Rs/Con/M | clear | |
| ToU | peak | 46.85 | 1,000 | Rs/Con/M | clear | |
| ToU | off-peak | 40.53 | (one fixed charge for the connection) | — | clear | |

### 3c. V2, all 11 XWDISCOs

- Source: Annex-A-1, S279 p15, [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/02%20Feb/S.R.O.%20279%281%292026%20dated%2012-02-2026.pdf).
- The scan is blurred, so every row is "hard to read". Each value matches the clear K-Electric Annex-C (3d), the Motion table (S279 p6) and the Before/After table (S279 p9).
- Effective **V2 start (unclear; stored from 01-02-2026, uncertain until 01-03-2026)**, to **13-01-2027 (derived; Annex-B-1, §3e)**.

| Class | Slab or charge | Variable (Rs/kWh) | Fixed | Fixed unit | Confidence | Checked by owner |
|---|---|---|---|---|---|---|
| Lifeline | up to 50 units | 3.95 | — | — | hard to read | |
| Lifeline | 51–100 units | 7.74 | — | — | hard to read | |
| Protected | 1–100 units | 10.54 | 200 | Rs/kW/month (sanctioned load) | hard to read | |
| Protected | 101–200 units | 13.01 | 300 | Rs/kW/month | hard to read | |
| Unprotected | 1–100 units | 22.44 | 275 | Rs/kW/month | hard to read | |
| Unprotected | 101–200 units | 28.91 | 300 | Rs/kW/month | hard to read | |
| Unprotected | 201–300 units | 33.10 | 350 | Rs/kW/month | hard to read | |
| Unprotected | 301–400 units | 36.46 | 400 | Rs/kW/month | hard to read | |
| Unprotected | 401–500 units | 38.95 | 500 | Rs/kW/month | hard to read | |
| Unprotected | 501–600 units | 40.22 | 675 | Rs/kW/month | hard to read | |
| Unprotected | 601–700 units | 41.85 | 675 | Rs/kW/month | hard to read | |
| Unprotected | above 700 units | 47.20 | 675 | Rs/kW/month | hard to read | |
| ToU (≥5 kW) | peak | 46.85 | 675 | Rs/kW/month, on max(50% of sanctioned load, MDI) | hard to read | |
| ToU (≥5 kW) | off-peak | 34.53 | (one fixed charge for the connection) | — | hard to read | |

### 3d. V2, K-Electric

- Source: Annex-C, S279 p20, [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/02%20Feb/S.R.O.%20279%281%292026%20dated%2012-02-2026.pdf).
- The page is clear. Effective V2 start (unclear), to open.

| Class | Slab or charge | Variable (Rs/kWh) | Fixed | Fixed unit | Confidence | Checked by owner |
|---|---|---|---|---|---|---|
| Lifeline | up to 50 units | 3.95 | — | — | clear | |
| Lifeline | 50–100 units | 7.74 | — | — | clear | |
| Protected | 1–100 units | 10.54 | 200 | Rs/kW/M | clear | |
| Protected | 101–200 units | 13.01 | 300 | Rs/kW/M | clear | |
| Unprotected | 1–100 units | 22.44 | 275 | Rs/kW/M | clear | |
| Unprotected | 101–200 units | 28.91 | 300 | Rs/kW/M | clear | |
| Unprotected | 201–300 units | 33.10 | 350 | Rs/kW/M | clear | |
| Unprotected | 301–400 units | 36.46 | 400 | Rs/kW/M | clear | |
| Unprotected | 401–500 units | 38.95 | 500 | Rs/kW/M | clear | |
| Unprotected | 501–600 units | 40.22 | 675 | Rs/kW/M | clear | |
| Unprotected | 601–700 units | 41.85 | 675 | Rs/kW/M | clear | |
| Unprotected | above 700 units | 47.20 | 675 | Rs/kW/M | clear | |
| ToU | peak | 46.85 | — | — | clear | |
| ToU | off-peak | 34.53 | 675 | Rs/kW/M (printed on the off-peak line) | clear | |

**Applicability to HAZECO and TESCO: clear.**

- Annex-A of both decisions has separate "TESCO" and "HAZECO" columns (S279 p14).
- D0112 is addressed to the CEOs of HAZECO and TESCO (S52 p3–4).
- The GoP applicable rate in Annex-A-1 is one national uniform rate for "XWDISCOs".
- S.R.O. numbers now confirmed (§0b): HAZECO is S.R.O. 43(I)/2026 (it amends S.R.O. 1167(I)/2025 of 01-07-2025), TESCO is S.R.O. 51(I)/2026.

**DESCO**: not in either annex. Left out, as agreed.

---

### 3e. V3, Annex-B-1 (PYA removed), all 11 XWDISCOs — from about 13-01-2027

- Source: Annex-B-1, S279 p18 (residential block), [PDF](https://nepra.org.pk/tariff/Tariff/Notifications/2026/02%20Feb/S.R.O.%20279%281%292026%20dated%2012-02-2026.pdf); timing D0112 para 26 (S46 p13).
- Read visually and compared with S279 p15 (V2 Annex-A-1). The scan is blurred, so every row is **hard to read**.
- Round 4: NEPRA's own copy of the 11-02-2026 decision (Annex-B-1, p17) was checked too. It is still blurred (§0d item 4). **V3 stays draft**; the "Same as V2?" column is a reading, not a check.
- Effective **about 13-01-2027 (derived)**, start uncertain until 01-02-2027; to open.

| Class | Slab or charge | Variable (Rs/kWh), GoP applicable | Fixed | Fixed unit | Same as V2 (§3c)? | Confidence | Checked by owner |
|---|---|---|---|---|---|---|---|
| Lifeline | up to 50 units | 3.95 | — | — | yes | hard to read | |
| Lifeline | 51–100 units | 7.74 | — | — | yes | hard to read | |
| Protected | 1–100 units | 10.54 | 200 | Rs/kW/month (sanctioned load) | yes | hard to read | |
| Protected | 101–200 units | 13.01 | 300 | Rs/kW/month | yes | hard to read | |
| Unprotected | 1–100 units | 22.44 | 275 | Rs/kW/month | yes | hard to read | |
| Unprotected | 101–200 units | 28.91 | 300 | Rs/kW/month | yes | hard to read | |
| Unprotected | 201–300 units | 33.10 | 350 | Rs/kW/month | yes | hard to read | |
| Unprotected | 301–400 units | 36.46 | 400 | Rs/kW/month | yes | hard to read | |
| Unprotected | 401–500 units | 38.95 | 500 | Rs/kW/month | yes | hard to read | |
| Unprotected | 501–600 units | 40.22 | 675 | Rs/kW/month | yes | hard to read | |
| Unprotected | 601–700 units | 41.85 | 675 | Rs/kW/month | yes | hard to read | |
| Unprotected | above 700 units | 47.20 | 675 | Rs/kW/month | yes | hard to read | |
| ToU (≥5 kW) | peak | 46.85 | 675 | Rs/kW/month, on max(50% of sanctioned load, MDI) | yes | hard to read | |
| ToU (≥5 kW) | off-peak | 34.53 | (one fixed charge for the connection) | — | yes | hard to read | |
| Minimum charge | single / three phase | — | 75 / 150 | Rs/month, only where no fixed charge applies | yes | hard to read | |

## 4. Rules (exact source wording)

| Rule | Exact wording | Source, PDF page | Confidence | Checked by owner |
|---|---|---|---|---|
| Previous-slab benefit, protected | "As per Authority's decision only protected residential consumers will be given the benefit of one previous slab." | Annex-A-1 note: S46 p16; S279 p15 | hard to read (small print; same text in both) | |
| Previous-slab benefit, lifeline | "As per Authority's decision, residential life line consumer will not be given any slab benefit." | same | hard to read | |
| Unprotected: no slab benefit | **No explicit wording.** Inferred from "only protected … will be given the benefit". Reading used in §7: all units billed at the single slab rate the month's total falls in. | inference | **derived rule** (accepted provisionally, §0; CSM example supports it, §0b) | |
| Minimum charge | "Under tariff A-1, there shall be minimum monthly customer charge at the following rates even if no energy is consumed. For consumers where monthly Fixed charges are applicable, no minimum charges shall be applicable on such consumers, even if no energy is consumed. a) Single Phase Connections: Rs. 75/- per consumer per month b) Three Phase Connections: Rs. 150/- per consumer per month" | S46 p16 (V1); S279 p15 (V2) | hard to read ("75" clear; "150" partly cut in S52/S46, readable in S279) | |
| Fixed-charge basis, non-ToU (V2) | "The fixed charges for Non-ToU domestic consumers shall be applicable based on the sanctioned load." | S279 p15 note; also S279 p6 Note 1 | clear (p6) | |
| Fixed-charge basis, ToU (V2) | "The fixed charges for ToU domestic consumers shall be applicable based on 50% of the sanctioned load or MDI, whichever is higher." | S279 p15; p6 Note 2 | clear (p6) | |
| ToU, MDI missing (Feb 2026 only) | "For the month of February 2026, for TOU domestic consumers, where MDI is not available, fixed charges shall be applicable based on 50% of the sanctioned load." | S279 p15 | hard to read | |
| Who is ToU | Row "b) For Sanctioned load 5 kW & above — Time Of Use". Row "a) For Sanctioned load less than 5 kW" covers the slabs. | S46 p16; S279 p15 | hard to read | |
| Fixed charges exclude lifeline | "the fixed charges for all domestic consumers, except lifeline consumers is being introduced/revised" (para 8); "fixed charges have been levied / revised on domestic consumers, other than lifeline consumers, ranging from Rs.200/kW/ month to Rs.675/kW/month" (para 19) | S279 p5, p12 | clear | |
| Which slab's fixed charge applies | **Not stated.** Inference used in §7: the fixed charge of the slab row the month's consumption falls in. | — | **derived rule** (accepted provisionally, §0) | |
| Protected eligibility (e.g. consumption limit over past months) | "≤ 200 kWh per month consistently for the past 6 months", non-ToU (§0b) | S46 p44 (Annex-V) | clear; **user confirms** status | |
| Lifeline eligibility | Single phase, sanctioned load up to 1 kW, non-ToU, max of last 12 months and current month ≤ 100 units (§0b) | S46 p44 (Annex-V) | clear; **user confirms** status | |
| Rounding (units, kW, rupees) | **Not found** in the notices, Annex-V or the CSM. App: exact values, each line rounded to the paisa, labelled derived rule. | — | **not found** | |
| Mid-cycle tariff change (pro-rating) | **No rule found.** The only hint is the February 2026 note above. As agreed: no pro-rating; show both versions and say the rule is unconfirmed. | — | **not found** | |
| ToU peak and off-peak hours | XWDISCOs: Dec–Feb 5–9 PM; Mar–May 6–10 PM; Jun–Aug 7–11 PM; Sep–Nov 6–10 PM (Annex-V, all 11 notices). KE: Apr–Oct 6:30–10:30 PM; Nov–Mar 6–10 PM (KE-TS). | §0b | clear; **no advice until the owner confirms** | |
| Partial-month fixed charge, kW rounding | **Not found.** | — | **not found** | |

---

## 5. Adjustments billed on top of the base tariff

| Adjustment | Rate | Unit | Billing months | Reference period | Exemptions (exact) | K-Electric? | Source, PDF page | Confidence | Checked by owner |
|---|---|---|---|---|---|---|---|---|---|
| FFCA | 2.86 | Rs/kWh | Dec-2026, Jan-2027, Feb-2027 | Oct, Nov, Dec 2026 respectively | "Shall be applicable to all the consumer categories of KE and XWDISCOs, except lifeline consumers, Electric Vehicle Charging Stations (EVCS) and pre-paid electricity consumers of all categories who opted for pre-paid tariff." (stated in DFCA10 for the Dec-2026 billing month; the S2353 order itself names no exemptions) | **Yes**: "the FFCA approved for XWDISCOs shall also be applicable on KE consumers, with same application period." | S2353 p14 para 33(i), p15 para 33(v); DFCA10 p9–10 para 31 | clear | |
| FFCA charging basis | — | — | — | — | "FFCA shall be charged on units billed during the month in which FFCA is being applied." "FFCA shall be shown separately in the bills of consumers." | — | S2353 p14 | clear | |
| Monthly FCA during the FFCA period | not charged | — | Dec-2026 – Feb-2027 | — | "the FCA determined by NEPRA shall not be recovered from consumers during the FFCA control period" | — | S2353 p14 para 33(iii) | clear | |
| QTA Q3 CY2026 | 1.1948 | Rs/kWh | Dec-2026, Jan-2027, Feb-2027 | Q3 (Jul–Sep) CY2026 | "applicable to all consumer categories, except lifeline consumers, units billed for incremental consumption package, and prepaid consumers." | **Yes**: "shall also be billed to the consumers of K-Electric, except lifeline, …" | DQ3 p11–12 paras 26, 28 | clear. **Gazette notice found: S.R.O. 2356(I)/2026, 09-12-2026** (§0b), same rate, months and exemptions. | |
| QTA Q2 CY2026 | 0.5194 | Rs/kWh | Sep, Oct, Nov 2026 | Q2 (Apr–Jun) CY2026 | same wording as Q3 | **Yes** | S1501 p1 paras 2–3 | clear | |
| QTA Q1 CY2026 (S.R.O. 953(I)/2026), Q2 FY2025-26 (S.R.O. 459(I)/2026) and S.R.O. 80(I)/2026 | **not transcribed** | — | 2026 billing months before September | — | — | — | NEPRA listing only | **not found** (not read) | |
| Monthly FCA, billing months Jan–Nov 2026 (FCA Nov-2025 … Sep-2026) | **not transcribed** | — | — | — | — | K-Electric: no 2026 KE-specific FCA decisions on NEPRA's KE page | 11 NEPRA decisions listed | **not found** (not read) | |
| Debt Service Surcharge / PHL surcharge (domestic) | **unknown — not included, unconfirmed** (§0b: exists per the Ministry of Energy; no rate notification found) | — | — | — | D0112 para 20 only quotes a commentator: "DSS of Rs 3.23 /kWh". Whether it is a separate bill line or inside the GoP rate is **not confirmed**. | — | S52 p12 (comment, not a rate) | **not found** | |

**Consequence for the app (owner decision 5):** for billing months before December 2026, FPA and QTA show as **"not included"**, never zero; earlier adjustments are not transcribed. For December 2026 to February 2027, FFCA and QTA are known, subject to owner approval.

---

## 6. Taxes, duties and fees

| Item | Rule (exact) | Source, PDF page | Confidence | Checked by owner |
|---|---|---|---|---|
| Sales tax (GST) rate | s.3(1): "there shall be charged, levied and paid a tax known as sales tax at the rate of [eighteen] per cent of the value of— (a) taxable supplies made by a registered person …" | STA p28 | clear | |
| GST base for electricity | s.2(46)(i): "in case of supply of electric power and gas by a distribution company, the total amount billed including price of electricity …, charges, rents, commissions and all duties and taxes local, provincial and federal but excluding the amount of late payment surcharge and the amount of sales tax" | STA p26 | clear. **But the base includes electricity duty and PTV fee, which are unconfirmed.** | |
| Residential GST exemption | None found for residential consumers in general. **Tribal areas:** "Supplies of electricity, as made from the day of assent to the Constitution (Twenty-fifth Amendment) Act, 2018, till [30th June, 2026], to all residential and commercial consumers in tribal areas …" | STA p176 (Sixth Schedule) | hard to read (table layout). **Extension after 30-06-2026 not confirmed** (Finance Act 2026 not read). Affects TESCO. | |
| Further tax (unregistered or non-active buyer) | s.3(1A): "further tax at the rate of [four] percent … provided that the Federal Government may, by notification … specify the taxable supplies in respect of which the further tax shall not be charged" | STA p28 | clear rule. **Whether it applies to domestic consumers is not found.** | |
| Retailer tax via the bill (s.3(9)) | Applies to retailers only | STA (s.3(9)) | not applicable to residential | |
| Income tax, s.235 (domestic) | s.235(1): advance tax "on the amount of electricity bill of a commercial or industrial or domestic consumer: Provided that … shall not apply to a domestic consumer … if his name appears on the Active Taxpayers' List." Rates: "(i) zero percent the amount of monthly bill is less than Rs.25,000; and (ii) 7.5% if the amount of monthly bill is Rs. 25,000 or more". Base: "electricity bill inclusive of sales tax and all incidental charges". | ITO p499 (s.235); p574 (First Schedule Part IV Div IV) | clear (layout interleaved with footnotes, wording intact) | |
| Electricity duty (provincial) | XWDISCOs: no provincial notification found; PD-FAQ (undated) says 1.0%–1.5% of variable charges. K-Electric schedule: domestic 1.5% of variable charges. | PD-FAQ; KE-TS | **unconfirmed → not included** | |
| PTV licence fee | PD-FAQ (undated): Rs 35 per domestic bill. S.R.O. 1358(I)/2025 (29-07-2025, on collection) not read. | PD-FAQ | **unconfirmed → not included** | |

**Consequence:** the GST base includes duties and fees that are unconfirmed, so a full bill total cannot be confirmed. As instructed:

- the app shows **"Estimated charges before taxes"**;
- rupee budgets are disabled and unit budgets kept, unless the owner decides otherwise (see §10, question 3).

---

## 7. Hand-worked examples (V2 rates, December 2026 billing month)

- Base rates come from §3c and §3d; the XWDISCO and K-Electric residential rates are identical.
- Lines are computed exactly and shown to the paisa. The tax lines are illustrations only (see §6).

### A. Protected, 150 units, sanctioned load 2 kW, single phase

| Line | Working | Rs |
|---|---|---|
| Energy, first 100 units (one-previous-slab benefit) | 100 × 10.54 | 1,054.00 |
| Energy, next 50 units | 50 × 13.01 | 650.50 |
| Fixed charge (101–200 protected row) | 300 × 2 kW | 600.00 |
| FFCA | 150 × 2.86 | 429.00 |
| QTA Q3 | 150 × 1.1948 | 179.22 |
| **Estimated charges before taxes** | | **2,912.72** |
| Illustration only: GST 18% on the lines above | 2,912.72 × 0.18 | 524.29 (unconfirmed base) |
| s.235 | bill < Rs 25,000 | 0.00 |

### B. Unprotected, 350 units, sanctioned load 4 kW

| Line | Working | Rs |
|---|---|---|
| Energy (no slab benefit: all units at the 301–400 rate) | 350 × 36.46 | 12,761.00 |
| Fixed charge (301–400 row) | 400 × 4 kW | 1,600.00 |
| FFCA | 350 × 2.86 | 1,001.00 |
| QTA Q3 | 350 × 1.1948 | 418.18 |
| **Estimated charges before taxes** | | **15,780.18** |
| Illustration only: GST 18% | 15,780.18 × 0.18 | 2,840.43 |
| s.235 | 18,620.61 < Rs 25,000 | 0.00 |

The same 350 units under **V1** (January 2026), base only: 350 × 37.99 = 13,296.50, plus fixed Rs 200 per consumer = **13,496.50**. This is the "show both versions" display used when a cycle spans the V1 to V2 change.

### C. Time-of-use, sanctioned load 8 kW, peak 120 units, off-peak 480 units, MDI 5 kW

| Line | Working | Rs |
|---|---|---|
| Peak energy | 120 × 46.85 | 5,622.00 |
| Off-peak energy | 480 × 34.53 | 16,574.40 |
| Fixed charge | 675 × max(50% × 8 = 4, MDI 5) = 675 × 5 | 3,375.00 |
| FFCA | 600 × 2.86 | 1,716.00 |
| QTA Q3 | 600 × 1.1948 | 716.88 |
| **Estimated charges before taxes** | | **28,004.28** |
| Illustration only: GST 18% | 28,004.28 × 0.18 | 5,040.77 |
| Illustration only: s.235, 7.5% (not on the ATL; bill ≥ 25,000) | 33,045.05 × 0.075 | 2,478.38 |

This example works only from **separate peak and off-peak register readings** plus the **MDI**. The peak hours are unconfirmed, so the app cannot split a single register into peak and off-peak, and cannot advise on shifting load.

### D. Lifeline, 80 units

80 × 7.74 = **619.20**. No fixed charge, FFCA or QTA (lifeline is exempt). The minimum charge of Rs 75 (single phase) is below this, so it does not apply.

---

## 8. Hard-to-read numbers and pass differences

Pass 1 = my visual reading of the rendered image. Pass 2 = Tesseract. Ref = another official table with the same figure.

| # | Item | Pass 1 | Pass 2 | Ref | Resolution |
|---|---|---|---|---|---|
| 1 | V1 Annex-A-1 (S46 p16, S52 p16), whole residential block | values as in §3a | unreadable (noise) | Annex-C S52 p21 (clear); S279 p9 "Before" column | Taken from pass 1, which agrees with both refs. Marked **hard to read**. |
| 2 | V1 KE 301–400 | 37.99 | 37.95 | S279 p9 "Before" 37.99; D0112 text layer "37.00" | 37.99 |
| 3 | V1 KE ToU off-peak | 40.53 | "4053" | D0112 text layer 40.53 | 40.53 |
| 4 | V1 KE 601–700 fixed | 800 | "8Q0" | S279 p9 "Before" 800 | 800 |
| 5 | V1 601–700 variable | 42.76 | 42.76 (KE) | D0112 text layer shows "43.76" in A-1 and 42.76 in Annex-C | 42.76; the text-layer 43.76 is a scanner OCR error |
| 6 | V1 A-1 ToU off-peak fixed (XWDISCO) | (one charge, 1,000) | — | Annex-C | hard to read |
| 7 | V2 KE up to 50 (lifeline) | 3.95 | 1.95 | S279 p6 and p9: 3.95 | 3.95 |
| 8 | V2 KE 101–200 unprotected, fixed | 300 | 200 | S279 p6 300; p9 300; S279 p14 Annex-A 300 | 300 |
| 9 | V2 KE 101–200 unprotected, variable | 28.91 | "28191" | p9 28.91 | 28.91 |
| 10 | V2 KE ToU peak | 46.85 | 45.85 | S279 p6 46.85; p9 cross-check | 46.85 |
| 11 | V2 KE 501–700 fixed | 675 | "E75" / "B75" | p6, p9: 675 | 675 |
| 12 | V2 Annex-A-1 (S279 p15), whole residential block | values as in §3c | unreadable (noise) | Annex-C p20; p6; p9 | Taken from pass 1. Marked **hard to read**. |
| 13 | V2 Motion table (S279 p6), several cells | values as in §3c | partly garbled (e.g. "15.44", "33.40", "50") | p20, p9 | Pass 1 agrees with p20 and p9 |
| 14 | Minimum charge, three-phase | Rs 150 | — | cut off in S52 p16; readable in S279 p15 | hard to read |
| 15 | Prepaid residential rates (V1 48.13? / V2 42.12?) | unclear | — | — | **Not used** (prepaid is out of scope) |
| 16 | S2353 notification number | 2353 | text layer "-c3" (handwritten) | NEPRA listing "S.R.O. 2353(I)/2026" | 2353 from the listing |

**Weighted ToU average** in S279 p9: "41.84 → 37.09". These are averages for presentation, not billing rates, and are **not used**.

---

## 9. Data model as built (Part B, no rates loaded)

Migrations `20261224000100`–`000300` (see [database.md](database.md)):

1. **`tariff_sources`**: title, `https` URL, issuer, notification number and date, date checked.
2. **`tariff_versions`**: one per provider and category (V1 and V2 are separate rows for each of the 12
   providers); `[effective_from, effective_to)`; `effective_from_basis` (`stated` / `derived`, shown as a
   derived rule); minimum charges per phase; `status` `draft` → `approved` (with `approved_at`,
   `approved_by`) → `withdrawn`. Approved rows are frozen; approved versions cannot overlap.
3. **`tariff_charges`**: `rate_class` (`lifeline`, `protected`, `unprotected`, `time_of_use`), register,
   `slab_method` (`telescopic` for protected; `whole_slab` for lifeline and unprotected), unit range,
   energy rate, fixed charge with `fixed_charge_basis` (`none`, `per_connection_month` V1,
   `per_kw_sanctioned` V2 non-ToU, `per_kw_billing_demand` + `billing_demand_share` 0.5 for V2 ToU),
   source page.
4. **`tariff_adjustments`** + providers: kind (`fuel_charges_adjustment` for FCA/FFCA,
   `quarterly_adjustment`), Rs/kWh, billing months, exemptions (`lifeline`, `prepaid`, `ev_charging`,
   `incremental_package`), status.
5. **`tax_rules`** + provider exclusions: `treatment` `estimate` (sales tax, on the charges shown),
   `not_included` (electricity duty, PTV fee, DSS, further tax), `note_only` (s.235, with its threshold);
   TESCO excluded from sales tax.
6. **Connection**: reuses `sanctioned_load_kw` and `meter_type`; new `residential_status` (+ confirmation
   time; user-confirmed), `residential_status_hint` (from retired sub-categories, never used),
   `is_prepaid`, `has_net_metering`. Time of use stays on the meter (`metering_mode`).
7. **Bill**: new `mdi_kw`.
8. **Round 3, migration `20261224000400`** (0016): `tariff_versions.effective_from_uncertain_until` (§0c item 2);
   `tariff_peak_periods` (display-only peak hours per version, each with its own source; approved-only RLS; frozen with
   the version); `tariff_sources_not_synthetic` (a source on the reserved `.invalid` domain or titled "synthetic"
   cannot be stored, so the app's synthetic test data can never be loaded into a real database).

Not built (by instruction): ATL flag, forecast, budget.

## 10. Questions for the owner (open)

1. ~~Approve the rates~~: approved in round 5 (§0e). Not loaded because unreadable: V1 XWDISCO ToU energy rates, minimum charges.
2. ~~Long periods~~: decided (round 3). Billing-month days, with a note when the 30-day method differs.
3. ~~Peak hours~~: decided (round 3). Display only, as sourced. S.R.O. 52 has no hours; KE's come from KE's page (§0c item 5).
4. **Electricity duty, PTV fee, DSS, further tax**: not approved. The official sources found are undated or contradictory (§0b). DSS research and a recommendation are in §0f. Rupee budgets stay off until each is confirmed as charged or not.
8. **FFCA for lifeline, prepaid and EV charging in January–February 2027**: S.R.O. 2353 names no exempt group; NEPRA's FCA decisions for those months are not issued yet. Shown as "not included, unconfirmed" for those groups (§0e).
5. **TESCO sales tax**: the Finance Act 2026 does **not** extend serial 154 (§0c item 6). Other instruments were not checked. Keep "no sales tax line", or add one from 01-07-2026?
6. **V3 (Annex-B-1)**: stays draft. Neither official copy found is clear enough to check its rows (§0d item 4). A clean copy is needed before its rows (§3e) and its start (13-01-2027, uncertain until 01-02-2027) can be approved, separately from V2. CY2027 rebasing: no notification yet.
7. ~~Missing charges from the user's own bills~~ (§11): **not approved to build** (round 5). Review comments recorded in §11.

Answered in the Step 2 review: V2 start date, the two inferences, GST display, ToU estimates, earlier adjustments, seed versus migration (providers are now delivered by migration 0014; tariffs will be too).

## 11. Proposal (not built): estimating the missing charges from the user's own saved bills

**Round 5 (2026-12-24): NOT APPROVED TO BUILD. Recorded only.** Owner's review comments, to apply if it is ever built:

1. **Separate per-unit surcharges from flat fees.** A per-unit surcharge (e.g. DSS) grows with units; a flat fee (e.g. PTV
   fee) does not. They must be measured and projected separately, not lumped into one share of the base.
2. **Treat tariff versions with identical rates as the same.** The "same tariff version" rule must not throw away bills
   just because a version was re-notified (e.g. a replacement copy such as `CY2026-V2.1`) with the same rates.
3. **Record why each bill was excluded** (other tax year, reconciliation warning, unreviewed OCR value, net-metered,
   negative adjustment, …), so the user can see which bills were used and why the others were not.
4. **Test on real bills by hand, outside the repository.** Real bills are never committed; the check is done manually
   with the owner's own bills, and only the conclusions are recorded.

**Problem.** Rupee budgets are off because electricity duty, PTV fee, DSS and further tax are unconfirmed, and income tax
depends on the full bill. The user's saved bills already show what was actually charged.

**Proposal.**
1. **Which bills count.** Only the connection's own saved bills that:
   - fall in the same tax year (since the last 1 July) and under the same tariff version as the estimate;
   - have itemised charges that add up to the amount payable (no reconciliation warning);
   - have no OCR value left unreviewed;
   - are not net-metered, prepaid or a detection or correction bill.

   At least **3** such bills are needed.
2. **What is measured, per bill.**
   - Base = `energy` + `fixed_charges` + `fpa` + `quarterly_adjustment` line items (what the engine estimates).
   - Proportional part = the `taxes` line items. Share = taxes ÷ base.
   - Flat part = the `other` line items (e.g. a PTV or meter fee), as rupees per bill.
   - **Excluded:** `arrears`, `credit`, late payment surcharge and instalments, wherever they appear. They depend on the
     account, not on usage.
3. **What is shown.**
   - A separate, labelled range under the estimate, never added to "Estimated charges before taxes": *"Taxes and other charges,
     based on your own bills (not a tariff calculation): about Rs X–Y."*
   - X–Y is the lowest to highest share × the estimate, plus the lowest to highest flat part, with the bill months used listed.
   - It **replaces** the sales tax line for that view, so sales tax is not counted twice: the bills' `taxes` lines already
     include it.
4. **A budget** could then use "estimate + this range", labelled as based on past bills, only after the owner approves the
   approach.

**When it would mislead (and must not be shown).**
- **Rules changed since those bills.** Tax changes come each 1 July (Finance Act), and duties and fees have been added or
  removed (electricity duty and PTV fee in July 2025, per news reports), as have exemptions (TESCO). Hence the
  same-tax-year rule, and a reset whenever an approved tax rule changes.
- **Usage crosses a threshold.** Income tax s.235 starts at a bill amount, so a bill near Rs 25,000 does not scale like a
  smaller one. Further tax depends on ATL status. A move between protected and unprotected changes the base itself.
  Don't show it when the estimate is outside the range of the bills used.
- **Mis-sorted line items.** If the user typed DSS as `energy` or arrears as `other`, the shares are wrong. Show which
  bills and lines were used, so the user can check.
- **Too few or too scattered bills.** Don't show it with fewer than 3 bills, or when the shares differ by more than 5
  percentage points.
- **Negative adjustments.** These change the tax base, so a month with a large credit adjustment gives an odd share.
  Exclude bills where `fpa` or `quarterly_adjustment` is negative.
- **A partial-coverage estimate.** The share would apply to a figure covering only some days. Show the range only when
  approved tariffs cover the whole period.
