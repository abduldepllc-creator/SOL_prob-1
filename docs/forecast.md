# Forecast and unit budget (Phase 3)

**The forecast is tested on synthetic households only. Nothing here shows how accurate it is for real homes.**

The forecast pages show **estimated charges before taxes**, never "your next bill". The "Not included" list stays visible
under every figure in rupees.

## What it does

1. **Units first.** It forecasts the units for the whole billing cycle, from the cycle start to the next reading date the
   user confirms. The result is a low, likely and high figure.
2. **Then charges.** Each of the three unit figures is priced **separately** by the existing estimate engine
   (`estimateBill`), using the approved tariff for the cycle. They are priced separately because crossing a slab limit
   can change the total sharply.
   - If no approved tariff covers the cycle, only the units forecast is shown.
   - The same refusals as the estimate screen apply: an uncovered period, ToU without registers, prepaid, net-metered.
   - For time-of-use connections, each total is split into peak and off-peak by the cycle's peak share so far.
3. **Warnings** are neutral and never give advice. They appear when:
   - the range crosses a slab limit, or the likely figure is within max(10 units, 10%) below one;
   - a **protected** user is near or above 200 units;
   - a **lifeline** user is near or above 100 units.

   For whole-slab tariffs the warning says all the cycle's units are charged at the next slab's rate. At most two notes
   are shown.

4. **Dashboard.** Once the user confirms the next reading date (on the estimate, forecast or budget page), it is saved for
   the cycle, and the dashboard card shows the likely units with the low–high range, and the likely figure's estimated
   charges before taxes when one approved tariff covers the whole cycle. A new bill starts a new cycle and clears it.

Code: `src/domain/forecast/forecast.ts`, `src/domain/forecast/warnings.ts`, `EstimateService.forecastCycle` in
`src/services/estimate-service.ts`, page `src/app/(app)/forecast/page.tsx`.

## Method

The forecast uses only the user's own readings and bills. It does not use paid APIs, weather data or AI services.

Three daily rates, each in units a day:

| Rate | Window | Used when |
|---|---|---|
| **This cycle** | cycle start → latest reading | always |
| **Recent** | the 60 days before the cycle start | at least 14 days of the window are covered |
| **Same period last year** | the cycle's dates, 365 days earlier | at least half the window is covered |

For each window, the readings or the bills are used, whichever covers more of the window.

- **Likely daily rate** = (days measured × cycle rate + 4 × recent + 4 × last year) ÷ (days measured + 4 + 4).
  - A missing reference rate is left out.
  - Each reference counts as 4 days of this cycle, so the cycle's own rate takes over as the days add up.
- **Likely units** = units so far + likely daily rate × days left.
- **Low and high.** The likely daily rate ± a margin, widened to include every rate found.

  | Days measured | Margin |
  |---|---|
  | under 14 | ±30% |
  | 14 to 20 | ±32% |
  | 21 or more | ±35% |

  The margin applies only to the days left, so the range narrows as the cycle goes on. A complete cycle gives
  low = likely = high.
- **Confidence**, with its reason shown in plain words:
  - **high**: at least 14 days measured, and all the rates agree (highest ÷ lowest ≤ 1.35);
  - **medium**: at least 14 days measured, or the rates agree;
  - **low**: otherwise.

  The level drops one step when the latest reading is more than 10 days old.

Missing readings, replaced meters and wrapped registers are handled by the existing interval code (`computeIntervals`):
- an interval across a meter change is not counted;
- days without readings simply do not count as measured.

## Minimum data, and why

| Data | Minimum before a forecast is shown |
|---|---|
| No usage before this cycle | **7 days** measured in this cycle |
| Recent or last-year usage available | **3 days** measured in this cycle |

Below the minimum, no forecast is shown. The page names the reading it needs and the date to take it, e.g. "Add a reading
on or after 1 Dec 2026". With no reading at all since the cycle start, it asks for one.

The backtest below supports these minimums:
- **With no earlier usage**, the error falls from 22.3% at 3 days to 18.4% at 7 days.
  - Below 7 days, the range also misses more often.
  - At 7 days the error is about the same as 3 days with earlier usage.
- **With earlier usage**, 3 days already gives 17.7%.
  - That is better than 7 days without it.
  - Waiting longer gains little until about two weeks.

## Backtest (synthetic data only)

`tests/unit/domain/forecast-backtest.test.ts`, with households from `tests/support/synthetic-households.ts`:
- **Households.** 300 seeded households over two years, each with:
  - its own base usage, seasonality and weekday pattern;
  - random spikes and holidays;
  - bills dated on the 22nd–26th;
  - readings every 3–12 days, some missing.
- **Method.** Every second-year cycle is forecast after 3, 5, 7, 10, 14 and 21 days. Each forecast is compared with the
  cycle's actual units.
- **Report.** Set `FORECAST_BACKTEST_REPORT=<file>` to write the full report as JSON.

| Days measured | Mean error, with earlier usage | Mean error, no earlier usage | Actual total inside low–high |
|---|---|---|---|
| 3 | 17.7% | 22.3% | 83.3% |
| 5 | 17.0% | 20.0% | 83.6% |
| 7 | 16.2% | 18.4% | 83.2% |
| 10 | 15.3% | 16.6% | 82.5% |
| 14 | 13.2% | 13.3% | 81.8% |
| 21 | 8.9% | 8.6% | 82.2% |

**Every forecast the app would show** (n = 15,718):

| Measure | Value |
|---|---|
| Mean absolute error | **14.1%** |
| Median | 10.2% |
| 90th percentile | 30.4% |
| Actual total inside the range | 82.6% |
| Mean width of the range | 49.7% of the likely figure |

**By confidence level:**

| Confidence | Mean error | Inside range | n |
|---|---|---|---|
| high | 6.2% | 90.1% | 1,427 |
| medium | 10.7% | 86.5% | 6,980 |
| low | 18.9% | 77.4% | 7,311 |

4,082 samples had no reading in the window and gave no forecast.

The constants were chosen against this backtest:
- **Reference weights.** 4, 6, 8, 10 and 14 were compared; 4 was best.
- **Margins.** The 80th percentile of the daily-rate error was about 0.31–0.34 at every stage.

The test fails if any of these stop holding:
- the error shrinks as days are added;
- earlier usage helps;
- at least 78% of actual totals fall inside the range;
- the confidence levels are ordered by error.

**This does not prove accuracy for real households.** The synthetic households follow patterns we wrote. Real homes
change appliances, guests, weather and meter-reading habits in ways the generator does not. Real accuracy is unknown
until the method is checked against real, consented data.

## Unit budget

- **One active budget per connection**, in units per billing cycle (`unit_budgets`, migration 0017; one active budget per
  connection is enforced by a partial unique index). Removing a budget ends it; an ended budget cannot be changed.
- **What is shown** (`src/domain/budget/budget.ts`, page `src/app/(app)/budget/page.tsx`):
  - used so far, units left and days left;
  - units a day so far, and the daily units to stay within budget;
  - the forecast (low, likely, high) against the budget.
- **States:**

  | State | When |
  |---|---|
  | on track | the high forecast is within budget |
  | may go over | the likely figure is within budget, the high one is not |
  | likely over | the likely figure is over budget, the low one is not |
  | cannot be met | even the low forecast is over |
  | exceeded | the units already used are over |
  | met | the cycle is complete and within budget |
  | no forecast | there is too little data for a forecast |

  When the budget can no longer be met, the page says so kindly and shows the closest realistic target: the low forecast,
  rounded up.
- **Rupee budgets stay off.** Electricity duty, PTV fee, DSS and further tax are not confirmed. The section 11 proposal in
  the tariff review is not built.

## Known limits

- The next reading date is not stored. It is entered on the page and kept in the URL only.
- The forecast does not use weather, holidays or appliance changes.
- The 365-day shift ignores leap days.
