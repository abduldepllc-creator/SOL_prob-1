import { describe, expect, it } from "vitest";

import { OWNER_SETTINGS } from "@/config/owner-settings";
import { applyDismissals, connectionAlerts, groupAlerts, type Alert, type AlertFacts } from "@/domain/alerts/alerts";
import { ALERT_KEY } from "@/domain/alerts/types";
import { toDateKey } from "@/domain/shared/time";

const C = "e0000000-0000-4000-8000-0000000000a1";

/** A connection on day 20 of a 30-day cycle, nothing unusual: no alerts. */
function facts(over: Partial<AlertFacts> = {}): AlertFacts {
  return {
    connectionId: C,
    today: "2026-12-21",
    meteringMode: "standard",
    status: "unprotected",
    cycle: { start: "2026-12-01", nextReadingDate: "2026-12-31", nextReadingDateSaved: true, unitsSoFar: 100 },
    forecast: { low: 140, likely: 150, high: 160, cycleDays: 30, confidence: { level: "high", reason: "Enough readings." } },
    forecastWeekAgo: null,
    slabs: { limits: [100, 200, 300], method: "telescopic" },
    lastBill: { id: "b1", billingMonth: "2026-11", dueDate: "2026-12-30", amountPayablePaisa: 500000, amountAfterDueDatePaisa: 650000, units: 150, days: 30 },
    budget: null,
    ...over,
  };
}
const one = (f: AlertFacts, type: Alert["type"]) => connectionAlerts(f).find((a) => a.type === type);

describe("alerts: the owner's limits", () => {
  it("uses the limits in owner-settings.ts", () => {
    expect(OWNER_SETTINGS.alerts).toMatchObject({ daysBefore: 3, increasePercent: 20, nearLimitPercent: 10, maxReturnsAfterDismiss: 1, hidePassedDueAfterDays: 14 });
    expect(OWNER_SETTINGS.alerts.forecastChange).toMatchObject({ percent: 10, minimumUnits: 20, orNewSlab: true, atMostEveryDays: 7 });
  });

  it("an ordinary cycle has no alerts", () => {
    expect(connectionAlerts(facts())).toEqual([]);
  });

  it("every alert has a valid key, a title, what, why and one next step, with calm words", () => {
    const f = facts({
      today: "2026-12-29",
      cycle: { start: "2026-12-01", nextReadingDate: "2026-12-31", nextReadingDateSaved: true, unitsSoFar: 260 },
      forecast: { low: 280, likely: 290, high: 300, cycleDays: 30, confidence: { level: "low", reason: "Only two readings." } },
      forecastWeekAgo: { likely: 220, asOf: "2026-12-22" },
      budget: { id: "u1", units: 250 },
    });
    const all = connectionAlerts(f);
    expect(all.map((a) => a.type).sort()).toEqual(["bill_due", "budget", "forecast_change", "limit", "reading_due", "use_increase"]);
    for (const a of all) {
      expect(a.key).toMatch(ALERT_KEY);
      expect(a.title.length).toBeGreaterThan(5);
      expect(a.what.length).toBeGreaterThan(10);
      expect(a.why.length).toBeGreaterThan(10);
      expect(a.next.href).toMatch(/^\/(readings|bills|forecast|budget)/);
      const text = `${a.title} ${a.what} ${a.why} ${a.next.label}`;
      expect(text).not.toMatch(/unpaid|you failed|your fault|guarantee|will save|urgent|!/i);
    }
  });
});

describe("alerts: meter reading expected within 3 days", () => {
  const at = (today: string, saved = true) =>
    one(facts({ today, cycle: { start: "2026-12-01", nextReadingDate: "2026-12-31", nextReadingDateSaved: saved, unitsSoFar: 100 } }), "reading_due");

  it("shows from 3 days before to the day itself", () => {
    expect(at("2026-12-27")).toBeUndefined();
    expect(at("2026-12-28")).toMatchObject({ severity: 1, title: "Meter reading expected in 3 days", key: "reading_due:2026-12-01:2026-12-31" });
    expect(at("2026-12-30")?.title).toBe("Meter reading expected tomorrow");
    expect(at("2026-12-31")).toMatchObject({ severity: 2, title: "Meter reading expected today" });
    expect(at("2027-01-01")).toBeUndefined();
  });

  it("says whether the date was confirmed or suggested from past bills", () => {
    expect(at("2026-12-30")?.what).toContain("the date you confirmed");
    expect(at("2026-12-30", false)?.what).toContain("going by the reading dates on your past bills");
  });

  it("no next reading date, or no cycle: no alert", () => {
    expect(one(facts({ today: "2026-12-30", cycle: { start: "2026-12-01", nextReadingDate: null, nextReadingDateSaved: false, unitsSoFar: null } }), "reading_due")).toBeUndefined();
    expect(one(facts({ today: "2026-12-30", cycle: null }), "reading_due")).toBeUndefined();
  });
});

describe("alerts: bill due within 3 days, or its due date has passed", () => {
  const at = (today: string) => one(facts({ today }), "bill_due");

  it("shows from 3 days before; severity goes up on the day and after it", () => {
    expect(at("2026-12-26")).toBeUndefined();
    expect(at("2026-12-27")).toMatchObject({ severity: 1, title: "Bill due in 3 days", key: "bill_due:b1" });
    expect(at("2026-12-30")).toMatchObject({ severity: 2, title: "Bill due today" });
    expect(at("2026-12-31")).toMatchObject({ severity: 3, title: "The bill’s due date has passed" });
    expect(at("2027-01-12")?.severity).toBe(3); // 13 days after
  });

  it("a passed due date is hidden 14 days after the due date", () => {
    expect(at("2027-01-12")).toMatchObject({ severity: 3 }); // 13 days after 30 December
    expect(at("2027-01-13")).toBeUndefined(); // 14 days after
    expect(at("2027-03-01")).toBeUndefined();
  });

  it("the 14-day limit changes at Karachi midnight", () => {
    // 2027-01-12T19:00:00Z is midnight starting 13 January in Karachi.
    expect(one(facts({ today: toDateKey(Date.parse("2027-01-12T18:59:59Z")) }), "bill_due")?.severity).toBe(3);
    expect(one(facts({ today: toDateKey(Date.parse("2027-01-12T19:00:00Z")) }), "bill_due")).toBeUndefined();
  });

  it("never says unpaid: payment is not recorded", () => {
    const a = at("2026-12-31")!;
    expect(`${a.title} ${a.what} ${a.why}`).not.toMatch(/unpaid/i);
    expect(a.what).toContain("does not record payments");
    expect(a.why).toContain("Rs 6,500 after the due date");
    expect(a.next.label).toContain("dismiss this if it is paid");
    expect(at("2026-12-28")?.what).toContain("(Rs 5,000 within the due date)");
  });

  it("no due date or no bill: no alert", () => {
    expect(one(facts({ today: "2026-12-29", lastBill: { ...facts().lastBill!, dueDate: null } }), "bill_due")).toBeUndefined();
    expect(one(facts({ today: "2026-12-29", lastBill: null }), "bill_due")).toBeUndefined();
  });

  it("amounts not on the bill are not made up", () => {
    const a = one(facts({ today: "2026-12-31", lastBill: { ...facts().lastBill!, amountAfterDueDatePaisa: null, amountPayablePaisa: null } }), "bill_due")!;
    expect(a.why).toContain("the amount after the due date printed on the bill may apply");
    expect(a.what).not.toContain("Rs");
  });
});

describe("alerts: expected use 20% or more above the last bill, per day", () => {
  const withLikely = (likely: number, bill: Partial<NonNullable<AlertFacts["lastBill"]>> = {}, cycleDays = 30) =>
    one(facts({ forecast: { low: likely, likely, high: likely, cycleDays, confidence: { level: "high", reason: "" } }, lastBill: { ...facts().lastBill!, ...bill } }), "use_increase");

  it("19% is not enough, 20% is", () => {
    expect(withLikely(178.5)).toBeUndefined(); // 19%
    expect(withLikely(179.99)).toBeUndefined(); // 19.99%
    expect(withLikely(180)).toMatchObject({ severity: 1, key: "use_increase:2026-12-01" }); // 20%
    expect(withLikely(180)?.what).toContain("6 units a day, 20% more than the 5 a day");
  });

  it("is compared per day: a longer cycle with the same daily use is not an increase", () => {
    // 5 units a day both times: 150 in 30 days before, 175 in 35 days now.
    expect(withLikely(175, {}, 35)).toBeUndefined();
    // Same total but a shorter cycle is more a day: 150 in 25 days = 6 a day, +20%.
    expect(withLikely(150, {}, 25)?.severity).toBe(1);
  });

  it("severity grows with each further 20%", () => {
    expect(withLikely(209.99)?.severity).toBe(1); // 39.99%
    expect(withLikely(210)?.severity).toBe(2); // 40%
    expect(withLikely(240)?.severity).toBe(3); // 60%
  });

  it("no forecast, no bill units or unknown bill days: no alert", () => {
    expect(one(facts({ forecast: null }), "use_increase")).toBeUndefined();
    expect(withLikely(300, { units: null })).toBeUndefined();
    expect(withLikely(300, { days: null })).toBeUndefined();
    expect(withLikely(300, { units: 0 })).toBeUndefined();
    expect(one(facts({ lastBill: null, forecast: { ...facts().forecast!, likely: 300 } }), "use_increase")).toBeUndefined();
  });

  it("a low-confidence forecast says so", () => {
    const a = one(facts({ forecast: { low: 150, likely: 200, high: 260, cycleDays: 30, confidence: { level: "low", reason: "Only two readings." } } }), "use_increase");
    expect(a?.confidenceNote).toBe("This forecast has low confidence: Only two readings.");
    expect(withLikely(200)?.confidenceNote).toBeNull();
  });
});

describe("alerts: near or past a slab limit, the protected limit or the lifeline limit", () => {
  const at = (likely: number, unitsSoFar: number, over: Partial<AlertFacts> = {}) =>
    one(
      facts({
        cycle: { start: "2026-12-01", nextReadingDate: "2026-12-31", nextReadingDateSaved: true, unitsSoFar },
        forecast: { low: likely - 10, likely, high: likely + 10, cycleDays: 30, confidence: { level: "high", reason: "" } },
        lastBill: { ...facts().lastBill!, units: 150 },
        ...over,
      }),
      "limit",
    );

  it("within 10% below the slab limit is near; above it likely; units so far above it already past", () => {
    expect(at(179.99, 100)).toBeUndefined();
    expect(at(180, 100)).toMatchObject({ severity: 1, title: "Close to the 200-unit slab limit", key: "limit:2026-12-01:200" });
    expect(at(200, 100)?.severity).toBe(1); // at the limit is not above it
    expect(at(200.01, 100)).toMatchObject({ severity: 2, title: "Likely to go above the 200-unit slab limit" });
    expect(at(230, 200)?.severity).toBe(2);
    expect(at(230, 200.01)).toMatchObject({ severity: 3, title: "Above the 200-unit slab limit" });
  });

  it("slab limits the last bill was already above do not count", () => {
    // Last bill 150 units: the 100 limit is not news. Forecast 120 is near nothing that counts.
    expect(at(120, 90)).toBeUndefined();
    // With no bill, every slab limit counts.
    expect(at(95, 90, { lastBill: null })).toMatchObject({ key: "limit:2026-12-01:100", severity: 1 });
  });

  it("describes the slab method of the tariff", () => {
    expect(at(210, 100)?.why).toContain("the units above 200 are charged at the next slab’s rate");
    expect(at(210, 100, { slabs: { limits: [100, 200, 300], method: "whole_slab" } })?.why).toContain("all the cycle’s units");
  });

  it("protected homes: the 200-unit protected limit, always, with its rule", () => {
    const a = at(185, 120, { status: "protected", slabs: { limits: [100, 200], method: "telescopic" }, lastBill: { ...facts().lastBill!, units: 190 } });
    expect(a).toMatchObject({ severity: 1, title: "Close to the 200-unit protected limit", key: "limit:2026-12-01:200" });
    expect(a?.why).toContain("unprotected rates");
    // Even when the last bill was above 200 units.
    expect(at(205, 120, { status: "protected", slabs: null, lastBill: { ...facts().lastBill!, units: 230 } })?.severity).toBe(2);
  });

  it("lifeline homes: the 100-unit lifeline limit", () => {
    const a = at(95, 60, { status: "lifeline", slabs: { limits: [50, 100], method: "telescopic" }, lastBill: { ...facts().lastBill!, units: 80 } });
    expect(a).toMatchObject({ title: "Close to the 100-unit lifeline limit", key: "limit:2026-12-01:100" });
    expect(at(95, 101, { status: "lifeline", slabs: null })?.severity).toBe(3);
  });

  it("only the most serious limit is shown", () => {
    const all = connectionAlerts(
      facts({
        cycle: { start: "2026-12-01", nextReadingDate: "2026-12-31", nextReadingDateSaved: true, unitsSoFar: 210 },
        forecast: { low: 280, likely: 290, high: 300, cycleDays: 30, confidence: { level: "high", reason: "" } },
        lastBill: { ...facts().lastBill!, units: 90 },
      }),
    ).filter((a) => a.type === "limit");
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ severity: 3, key: "limit:2026-12-01:200" });
  });

  it("no limit alerts for time-of-use meters, unconfirmed status or no cycle", () => {
    expect(at(210, 100, { meteringMode: "time_of_use" })).toBeUndefined();
    expect(at(210, 100, { status: null })).toBeUndefined();
    expect(one(facts({ cycle: null }), "limit")).toBeUndefined();
  });

  it("no forecast: only 'already past', from the readings themselves", () => {
    expect(at(150, 100, { forecast: null })).toBeUndefined();
    expect(one(facts({ forecast: null, cycle: { start: "2026-12-01", nextReadingDate: null, nextReadingDateSaved: false, unitsSoFar: 205 } }), "limit")).toMatchObject({ severity: 3, confidenceNote: null });
  });

  it("a low-confidence forecast says so; 'already past' does not need a forecast", () => {
    const low = { level: "low" as const, reason: "Only two readings." };
    expect(at(190, 100, { forecast: { low: 150, likely: 190, high: 230, cycleDays: 30, confidence: low } })?.confidenceNote).toContain("low confidence");
    expect(at(230, 205, { forecast: { low: 210, likely: 230, high: 250, cycleDays: 30, confidence: low } })?.confidenceNote).toBeNull();
  });
});

describe("alerts: unit budget", () => {
  const at = (likely: number | null, unitsSoFar: number, budget = 160) =>
    one(
      facts({
        cycle: { start: "2026-12-01", nextReadingDate: "2026-12-31", nextReadingDateSaved: true, unitsSoFar },
        forecast: likely === null ? null : { low: likely - 10, likely, high: likely + 10, cycleDays: 30, confidence: { level: "high", reason: "" } },
        budget: { id: "u1", units: budget },
      }),
      "budget",
    );

  it("likely to be exceeded, then exceeded", () => {
    expect(at(160, 100)).toBeUndefined();
    expect(at(160.01, 100)).toMatchObject({ severity: 1, title: "Unit budget likely to be exceeded", key: "budget:2026-12-01:u1" });
    expect(at(170, 160)?.severity).toBe(1);
    expect(at(170, 160.01)).toMatchObject({ severity: 2, title: "Unit budget exceeded" });
  });

  it("no forecast: only 'exceeded'", () => {
    expect(at(null, 150)).toBeUndefined();
    expect(at(null, 161)?.severity).toBe(2);
  });

  it("no budget: no alert", () => {
    expect(one(facts({ forecast: { ...facts().forecast!, likely: 999 } }), "budget")).toBeUndefined();
  });
});

describe("alerts: grouping, so a slab and a budget alert do not repeat the same message", () => {
  it("a budget equal to the limit becomes one alert", () => {
    const f = facts({
      cycle: { start: "2026-12-01", nextReadingDate: "2026-12-31", nextReadingDateSaved: true, unitsSoFar: 150 },
      forecast: { low: 200, likely: 210, high: 220, cycleDays: 30, confidence: { level: "high", reason: "" } },
      budget: { id: "u1", units: 200 },
    });
    const all = connectionAlerts(f);
    expect(all.filter((a) => a.type === "budget")).toHaveLength(0);
    const limit = all.find((a) => a.type === "limit")!;
    expect(limit.what).toContain("This is also your unit budget.");
  });

  it("a different budget stays separate, and neither alert repeats the forecast numbers", () => {
    const f = facts({
      cycle: { start: "2026-12-01", nextReadingDate: "2026-12-31", nextReadingDateSaved: true, unitsSoFar: 150 },
      forecast: { low: 200, likely: 213, high: 220, cycleDays: 30, confidence: { level: "high", reason: "" } },
      budget: { id: "u1", units: 180 },
    });
    const all = connectionAlerts(f);
    expect(all.map((a) => a.type)).toEqual(expect.arrayContaining(["budget", "limit"]));
    for (const a of all) expect(a.what).not.toContain("213");
    const group = groupAlerts({ id: C, nickname: "Home" }, f, applyDismissals(all, []))!;
    expect(group.summary).toEqual({ unitsSoFar: 150, forecast: { low: 200, likely: 213, high: 220 } });
  });

  it("the low-confidence note is said once for the group", () => {
    const f = facts({
      cycle: { start: "2026-12-01", nextReadingDate: "2026-12-31", nextReadingDateSaved: true, unitsSoFar: 120 },
      forecast: { low: 150, likely: 213, high: 260, cycleDays: 30, confidence: { level: "low", reason: "Only two readings." } },
      budget: { id: "u1", units: 180 },
    });
    const all = connectionAlerts(f);
    expect(all.filter((a) => a.confidenceNote).length).toBeGreaterThan(1);
    const group = groupAlerts({ id: C, nickname: "Home" }, f, applyDismissals(all, []))!;
    expect(group.confidenceNote).toBe("This forecast has low confidence: Only two readings.");
    expect(group.alerts.every((a) => a.confidenceNote === null)).toBe(true);
    expect(group.nickname).toBe("Home");
  });

  it("bill and reading alerts alone show no forecast summary; no alerts, no group", () => {
    const f = facts({ today: "2026-12-29" });
    const group = groupAlerts({ id: C, nickname: "Home" }, f, applyDismissals(connectionAlerts(f), []))!;
    expect(group.alerts.map((a) => a.type)).toEqual(["bill_due", "reading_due"]);
    expect(group.summary).toEqual({ unitsSoFar: null, forecast: null });
    expect(groupAlerts({ id: C, nickname: "Home" }, f, [])).toBeNull();
  });
});

describe("alerts: forecast changed", () => {
  const at = (likely: number, before: number | null, over: Partial<AlertFacts> = {}) =>
    one(
      facts({
        forecast: { low: likely - 10, likely, high: likely + 10, cycleDays: 30, confidence: { level: "medium", reason: "" } },
        forecastWeekAgo: before === null ? null : { likely: before, asOf: "2026-12-14" },
        slabs: { limits: [100, 300], method: "telescopic" },
        ...over,
      }),
      "forecast_change",
    );

  it("needs both 10% and 20 units", () => {
    expect(at(169.99, 150)).toBeUndefined(); // +19.99 units, 13%
    expect(at(170, 150)).toMatchObject({ severity: 1, title: "Forecast went up" }); // +20, 13%
    expect(at(219, 200)).toBeUndefined(); // +19 units, 9.5%
    expect(at(220, 200)?.severity).toBe(1); // +20, 10%
    expect(at(269.99, 250)).toBeUndefined(); // +19.99 units
    expect(at(274, 250)).toBeUndefined(); // +24 units but 9.6%
    expect(at(275, 250)?.severity).toBe(1); // +25, 10%
    expect(at(180, 200)).toMatchObject({ title: "Forecast went down" });
    expect(at(180, 200)?.what).toContain("down from 200 on 14 Dec 2026 (−20 units, 10%)");
  });

  it("or a new slab, even when small; both together are more serious", () => {
    expect(at(301, 295)).toMatchObject({ severity: 1 });
    expect(at(301, 295)?.what).toContain("different slab");
    expect(at(310, 280)?.severity).toBe(2);
    expect(at(301, 295, { slabs: null })).toBeUndefined();
  });

  it("no forecast, or none a week ago: no alert", () => {
    expect(at(150, null)).toBeUndefined();
    expect(one(facts({ forecast: null, forecastWeekAgo: { likely: 50, asOf: "2026-12-14" } }), "forecast_change")).toBeUndefined();
  });

  it("at most once a week: the key is the week of the cycle", () => {
    const keyOn = (today: string) => one(facts({ today, forecast: { ...facts().forecast!, likely: 200 }, forecastWeekAgo: { likely: 150, asOf: "2026-12-01" } }), "forecast_change")?.key;
    expect(keyOn("2026-12-14")).toBe("forecast_change:2026-12-01:w1");
    expect(keyOn("2026-12-15")).toBe("forecast_change:2026-12-01:w2");
    expect(keyOn("2026-12-21")).toBe("forecast_change:2026-12-01:w2");
    expect(keyOn("2026-12-22")).toBe("forecast_change:2026-12-01:w3");
  });

  it("a low-confidence forecast says so", () => {
    expect(at(200, 150, { forecast: { low: 150, likely: 200, high: 220, cycleDays: 30, confidence: { level: "low", reason: "Only two readings." } } })?.confidenceNote).toContain("low confidence");
  });
});

describe("alerts: dismissing, and coming back once only if worse", () => {
  const billAt = (today: string) => connectionAlerts(facts({ today })).filter((a) => a.type === "bill_due");
  const d = (severity: number, dismissCount = 1) => [{ connectionId: C, alertKey: "bill_due:b1", severity, dismissCount }];

  it("a dismissed alert stays hidden while it is no worse", () => {
    expect(applyDismissals(billAt("2026-12-28"), d(1))).toEqual([]);
    expect(applyDismissals(billAt("2026-12-29"), d(1))).toEqual([]);
  });

  it("it comes back once when worse, marked as returned", () => {
    const back = applyDismissals(billAt("2026-12-30"), d(1));
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ severity: 2, returned: true });
  });

  it("dismissed a second time, it stays hidden even if worse again", () => {
    expect(applyDismissals(billAt("2026-12-31"), d(2, 2))).toEqual([]);
  });

  it("dismissals of another connection or key do not hide it", () => {
    expect(applyDismissals(billAt("2026-12-28"), [{ connectionId: "other", alertKey: "bill_due:b1", severity: 9, dismissCount: 1 }])).toHaveLength(1);
    expect(applyDismissals(billAt("2026-12-28"), [{ connectionId: C, alertKey: "bill_due:b0", severity: 9, dismissCount: 1 }])[0].returned).toBe(false);
  });

  it("a new cycle starts fresh: its keys are new", () => {
    const next = connectionAlerts(
      facts({
        cycle: { start: "2027-01-01", nextReadingDate: "2027-01-31", nextReadingDateSaved: true, unitsSoFar: 250 },
        today: "2027-01-28",
        lastBill: null,
      }),
    );
    const old = [{ connectionId: C, alertKey: "limit:2026-12-01:200", severity: 3, dismissCount: 2 }, { connectionId: C, alertKey: "reading_due:2026-12-01:2026-12-31", severity: 2, dismissCount: 2 }];
    expect(applyDismissals(next, old).map((a) => a.key)).toEqual(["reading_due:2027-01-01:2027-01-31", "limit:2027-01-01:200"]);
  });
});

describe("alerts: dates in Asia/Karachi, around midnight", () => {
  // Karachi is UTC+5: 2026-12-27T19:00:00Z is midnight starting 28 December in Karachi.
  const at = (iso: string) => facts({ today: toDateKey(Date.parse(iso)) });

  it("the 3-day window opens at Karachi midnight, not UTC midnight", () => {
    expect(one(at("2026-12-27T18:59:59Z"), "reading_due")).toBeUndefined();
    expect(one(at("2026-12-27T19:00:00Z"), "reading_due")?.severity).toBe(1);
    expect(one(at("2026-12-26T18:59:59Z"), "bill_due")).toBeUndefined();
    expect(one(at("2026-12-26T19:00:00Z"), "bill_due")?.severity).toBe(1);
  });

  it("the due date passes at Karachi midnight", () => {
    expect(one(at("2026-12-30T18:59:59Z"), "bill_due")?.severity).toBe(2);
    expect(one(at("2026-12-30T19:00:00Z"), "bill_due")?.severity).toBe(3);
  });
});
