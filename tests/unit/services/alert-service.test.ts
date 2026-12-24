import { describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS } from "@/data/mock/demo-accounts";
import { createMockFileStorage } from "@/data/storage/mock-file-storage";
import type { AlertGroup } from "@/domain/alerts/alerts";
import { createAlertService } from "@/services/alert-service";
import { createBillService } from "@/services/bill-service";
import { createBudgetService } from "@/services/budget-service";
import { createConnectionService } from "@/services/connection-service";
import { createDocumentService } from "@/services/document-service";
import { createEstimateService } from "@/services/estimate-service";
import { createReadingService } from "@/services/reading-service";

import { createTestContext } from "../../support/test-repositories";

// SYNTHETIC tariff data and made-up readings and bills only.
const [demo, neighbour] = DEMO_ACCOUNTS;
const karachi = (local: string) => Date.parse(`${local}+05:00`);

async function setup() {
  const ctx = createTestContext();
  const clock = { now: karachi("2026-12-21T12:00:00") };
  const now = () => clock.now;
  const connections = createConnectionService({ repos: ctx.repos, protector: ctx.protector });
  const files = createMockFileStorage({ mode: "memory", root: ".data/test-uploads" });
  const documents = createDocumentService({ repos: ctx.repos, files, logger: { error: () => undefined, warn: () => undefined } });
  const bills = createBillService({ repos: ctx.repos, protector: ctx.protector, documents });
  const estimates = createEstimateService({ repos: ctx.repos, now, isProduction: () => false });
  const budgets = createBudgetService({ repos: ctx.repos, estimates });
  const readingService = createReadingService({ repos: ctx.repos, now: () => new Date(clock.now) });
  const alerts = createAlertService({ repos: ctx.repos, now, isProduction: () => false });

  const created = await connections.create(demo.id, {
    nickname: "Flat",
    providerId: "b1000000-0000-4000-8000-000000000001",
    tariffCategoryId: "c1000000-0000-4000-8000-000000000001",
    referenceNumber: "05 12345 6789055 U",
    meterType: "single_phase",
    meteringMode: "standard",
    sanctionedLoadKw: "2",
    meterMultiplier: "",
    status: "active",
    residentialStatus: "unprotected",
  });
  if (!created.ok) throw new Error(JSON.stringify(created.error));
  const connectionId = created.value.id;
  const meterId = created.value.meter!.id;
  let seq = 0;
  const reading = async (date: string, value: string) => {
    const id = `f2000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
    const r = await ctx.repos.readings.create(demo.id, {
      id,
      connectionId,
      meterId,
      readAt: `${date}T09:00:00+05:00`,
      kind: "regular",
      source: "manual_entry",
      status: "confirmed",
      supersedesId: null,
      correctionReason: null,
      notes: null,
      values: [{ register: "total", value, rolledOver: false, dialDigits: null }],
    });
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return id;
  };
  const bill = async (readingDate: string, previous: string, current: string, dueDate: string) => {
    const b = await bills.create(demo.id, {
      connectionId,
      billingMonth: readingDate.slice(0, 7),
      readingDate,
      dueDate,
      unitsBilled: String(Number(current) - Number(previous || current)),
      amountPayablePaisa: "5,000",
      amountAfterDueDatePaisa: "6,500",
      registers: { total: { previousReading: previous, currentReading: current } },
      lineItems: [],
    });
    if (!b.ok) throw new Error(JSON.stringify(b.error));
    return b.value.id;
  };
  return { ...ctx, clock, estimates, budgets, readingService, alerts, connectionId, meterId, reading, bill };
}

const value = <T,>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};
const groupOf = (groups: AlertGroup[], connectionId: string) => groups.find((g) => g.connectionId === connectionId);
const typesOf = (g: AlertGroup | undefined) => (g?.alerts ?? []).map((a) => a.type);

/** Two bills of 300 units in 30 days (10 a day), the newest due on 23 December; readings 8 a day this cycle. */
async function ordinary(t: Awaited<ReturnType<typeof setup>>) {
  await t.bill("2026-10-25", "", "700", "2026-11-08");
  const billId = await t.bill("2026-11-24", "700", "1000", "2026-12-23");
  await t.reading("2026-12-04", "1080");
  await t.reading("2026-12-14", "1160");
  await t.reading("2026-12-20", "1208");
  value(await t.estimates.saveNextReadingDate(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
  return billId;
}

describe("alert service: working out alerts when the page opens", () => {
  it("groups each connection's alerts under its name, with a count", async () => {
    const t = await setup();
    const billId = await ordinary(t);
    const view = value(await t.alerts.list(demo.id));
    const flat = groupOf(view.groups, t.connectionId)!;
    expect(flat.nickname).toBe("Flat");
    expect(typesOf(flat)).toEqual(["bill_due", "reading_due"]);
    expect(flat.alerts[0]).toMatchObject({ key: `bill_due:${billId}`, title: "Bill due in 2 days", next: { href: `/bills/${billId}` } });
    expect(flat.alerts[1]).toMatchObject({ key: "reading_due:2026-11-24:2026-12-24", title: "Meter reading expected in 3 days" });
    expect(view.count).toBe(view.groups.reduce((n, g) => n + g.alerts.length, 0));
    expect(view.today).toBe("2026-12-21");
  });

  it("several connections: every group is one of the user's own connections", async () => {
    const t = await setup();
    await ordinary(t);
    const mine = (await t.repos.connections.listByUser(demo.id)).map((c) => c.id);
    expect(mine.length).toBeGreaterThan(1);
    const view = value(await t.alerts.list(demo.id));
    for (const g of view.groups) expect(mine).toContain(g.connectionId);
    const theirs = value(await t.alerts.list(neighbour.id));
    expect(groupOf(theirs.groups, t.connectionId)).toBeUndefined();
  });

  it("a connection with no bills and no readings has no alerts and no error", async () => {
    const t = await setup();
    const view = value(await t.alerts.list(demo.id));
    expect(groupOf(view.groups, t.connectionId)).toBeUndefined();
  });

  it("a budget likely to be exceeded, with the forecast shown once for the group", async () => {
    const t = await setup();
    await ordinary(t);
    value(await t.budgets.set(demo.id, t.connectionId, "230"));
    const flat = groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)!;
    expect(flat.alerts.find((a) => a.type === "budget")?.title).toBe("Unit budget likely to be exceeded");
    expect(flat.summary.unitsSoFar).toBe(208);
    expect(flat.summary.forecast?.likely).toBeGreaterThan(230);
  });

  it("use 20% or more above the last bill, per day", async () => {
    const t = await setup();
    await t.bill("2026-10-25", "", "700", "2026-11-08");
    await t.bill("2026-11-24", "700", "1000", "2026-12-08");
    await t.reading("2026-12-04", "1150");
    await t.reading("2026-12-14", "1300");
    await t.reading("2026-12-20", "1390");
    value(await t.estimates.saveNextReadingDate(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    const flat = groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)!;
    const inc = flat.alerts.find((a) => a.type === "use_increase");
    expect(inc?.what).toMatch(/about 1\d\.\d units a day, \d+% more than the 10 a day on your November 2026 bill/);
    expect(inc?.severity).toBe(2); // 40% to 59%
  });

  it("the forecast changed since a week ago", async () => {
    const t = await setup();
    await t.bill("2026-10-25", "", "700", "2026-11-08");
    await t.bill("2026-11-24", "700", "1000", "2026-12-08");
    await t.reading("2026-12-04", "1100");
    await t.reading("2026-12-14", "1200");
    await t.reading("2026-12-20", "1350");
    value(await t.estimates.saveNextReadingDate(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    const flat = groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)!;
    const change = flat.alerts.find((a) => a.type === "forecast_change");
    expect(change).toMatchObject({ title: "Forecast went up", key: "forecast_change:2026-11-24:w3" });
    expect(change?.what).toContain("from 300 on 14 Dec 2026");
  });

  it("no forecast, no forecast alerts (only the bill)", async () => {
    const t = await setup();
    await t.bill("2026-11-24", "", "1000", "2026-12-23");
    const flat = groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)!;
    expect(typesOf(flat)).toEqual(["bill_due"]);
  });

  it("synthetic tariff data in production: bill alerts still work, nothing rests on the tariff", async () => {
    const t = await setup();
    await ordinary(t);
    const prod = createAlertService({ repos: t.repos, now: () => t.clock.now, isProduction: () => true });
    const flat = groupOf(value(await prod.list(demo.id)).groups, t.connectionId)!;
    expect(typesOf(flat)).toContain("bill_due");
    expect(typesOf(flat)).not.toContain("limit");
  });
});

describe("alert service: meter replacement and corrected readings", () => {
  it("after a meter replacement in this cycle, only alerts that do not need the cycle are shown", async () => {
    const t = await setup();
    await ordinary(t);
    value(await t.budgets.set(demo.id, t.connectionId, "100"));
    const replaced = await t.readingService.replaceMeter(demo.id, {
      connectionId: t.connectionId,
      oldMeterId: t.meterId,
      replacedOn: "2026-12-20",
      closingReadAt: "2026-12-20T10:00",
      closingValues: { total: { value: "1265" } },
      serialNumber: "SN-NEW-ALERTS",
      meteringMode: "standard",
      multiplier: "1",
      openingReadAt: "2026-12-20T11:00",
      openingValues: { total: { value: "0" } },
    });
    expect(replaced.ok).toBe(true);
    const flat = groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)!;
    expect(typesOf(flat)).toEqual(["bill_due"]);
  });

  it("a corrected reading replaces the old one in the alerts", async () => {
    const t = await setup();
    await t.bill("2026-10-25", "", "700", "2026-11-08");
    await t.bill("2026-11-24", "700", "1000", "2026-12-08");
    const wrong = await t.reading("2026-12-20", "1500");
    value(await t.estimates.saveNextReadingDate(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    value(await t.budgets.set(demo.id, t.connectionId, "450"));
    const before = groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)!;
    expect(before.alerts.find((a) => a.type === "budget")?.title).toBe("Unit budget exceeded");

    const corrected = await t.readingService.correct(demo.id, {
      connectionId: t.connectionId,
      supersedesId: wrong,
      correctionReason: "Misread a digit",
      readAt: "2026-12-20T09:00",
      values: { total: { value: "1250" } },
    });
    expect(corrected.ok).toBe(true);
    const after = groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId);
    expect(typesOf(after)).not.toContain("budget");
  });

  it("a budget equal to a slab limit is one alert, not two", async () => {
    const t = await setup();
    await t.bill("2026-10-25", "", "700", "2026-11-08");
    await t.bill("2026-11-24", "700", "1000", "2026-12-08");
    await t.reading("2026-12-20", "1500");
    value(await t.estimates.saveNextReadingDate(demo.id, t.connectionId, { nextReadingDate: "2026-12-24" }));
    value(await t.budgets.set(demo.id, t.connectionId, "400"));
    const flat = groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)!;
    expect(typesOf(flat)).not.toContain("budget");
    expect(flat.alerts.find((a) => a.type === "limit")).toMatchObject({ key: "limit:2026-11-24:400", severity: 3 });
    expect(flat.alerts.find((a) => a.type === "limit")?.what).toContain("This is also your unit budget.");
  });
});

describe("alert service: dismissing", () => {
  it("one alert per event: dismissed, it stays away on every later page open", async () => {
    const t = await setup();
    const billId = await ordinary(t);
    const before = value(await t.alerts.list(demo.id));
    value(await t.alerts.dismiss(demo.id, t.connectionId, `bill_due:${billId}`));
    const after = value(await t.alerts.list(demo.id));
    expect(after.count).toBe(before.count - 1);
    expect(typesOf(groupOf(after.groups, t.connectionId))).toEqual(["reading_due"]);
    expect(value(await t.alerts.list(demo.id)).count).toBe(after.count);
  });

  it("it returns once when worse (due date passed), and not again after a second dismissal", async () => {
    const t = await setup();
    const billId = await ordinary(t);
    const key = `bill_due:${billId}`;
    value(await t.alerts.dismiss(demo.id, t.connectionId, key));
    t.clock.now = karachi("2026-12-22T12:00:00"); // still due in 1 day: no worse
    expect(typesOf(groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId))).not.toContain("bill_due");
    t.clock.now = karachi("2026-12-23T12:00:00"); // due today: worse
    const back = groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)!.alerts.find((a) => a.key === key);
    expect(back).toMatchObject({ severity: 2, returned: true, title: "Bill due today" });
    value(await t.alerts.dismiss(demo.id, t.connectionId, key));
    t.clock.now = karachi("2026-12-26T12:00:00"); // due date passed: worse again, but it already came back once
    expect(groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)?.alerts.find((a) => a.key === key)).toBeUndefined();
    expect(await t.alerts.dismiss(demo.id, t.connectionId, key)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });

  it("a new bill starts fresh", async () => {
    const t = await setup();
    const billId = await ordinary(t);
    value(await t.alerts.dismiss(demo.id, t.connectionId, `bill_due:${billId}`));
    t.clock.now = karachi("2027-01-05T12:00:00");
    const newer = await t.bill("2026-12-24", "1000", "1300", "2027-01-07");
    const flat = groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)!;
    expect(flat.alerts.find((a) => a.type === "bill_due")).toMatchObject({ key: `bill_due:${newer}`, returned: false });
  });

  it("another user can never see or dismiss these alerts", async () => {
    const t = await setup();
    const billId = await ordinary(t);
    expect(await t.alerts.dismiss(neighbour.id, t.connectionId, `bill_due:${billId}`)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await t.repos.alertDismissals.listByUser(neighbour.id)).toEqual([]);
    expect(await t.repos.alertDismissals.listByUser(demo.id)).toEqual([]);
    // The owner still sees it.
    expect(typesOf(groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId))).toContain("bill_due");
  });

  it("only an alert showing now can be dismissed", async () => {
    const t = await setup();
    await ordinary(t);
    expect(await t.alerts.dismiss(demo.id, t.connectionId, "budget:2026-11-24:x")).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await t.alerts.dismiss(demo.id, "not-a-uuid", "bill_due:x")).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await t.alerts.dismiss("", t.connectionId, "bill_due:x")).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(await t.alerts.list("")).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
  });
});

describe("alert service: Asia/Karachi midnight", () => {
  it("the bill alert appears at Karachi midnight three days before the due date", async () => {
    const t = await setup();
    await t.bill("2026-11-24", "", "1000", "2026-12-24");
    t.clock.now = Date.parse("2026-12-20T18:59:59Z"); // 20 Dec, 23:59:59 in Karachi
    expect(groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)).toBeUndefined();
    t.clock.now = Date.parse("2026-12-20T19:00:00Z"); // 21 Dec, 00:00 in Karachi (still 20 Dec in UTC)
    expect(groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)?.alerts[0].title).toBe("Bill due in 3 days");
  });

  it("the due date passes at Karachi midnight", async () => {
    const t = await setup();
    await t.bill("2026-11-24", "", "1000", "2026-12-24");
    t.clock.now = Date.parse("2026-12-24T18:59:59Z");
    expect(groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)?.alerts[0].title).toBe("Bill due today");
    t.clock.now = Date.parse("2026-12-24T19:00:00Z");
    expect(groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)?.alerts[0].title).toBe("The bill’s due date has passed");
  });

  it("a passed due date stops showing 14 days after it, at Karachi midnight", async () => {
    const t = await setup();
    await t.bill("2026-11-24", "", "1000", "2026-12-24");
    t.clock.now = Date.parse("2027-01-06T18:59:59Z"); // 6 Jan, 23:59:59 in Karachi: 13 days after
    expect(groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)?.alerts[0].title).toBe("The bill’s due date has passed");
    t.clock.now = Date.parse("2027-01-06T19:00:00Z"); // 7 Jan in Karachi: 14 days after
    expect(groupOf(value(await t.alerts.list(demo.id)).groups, t.connectionId)).toBeUndefined();
  });
});
