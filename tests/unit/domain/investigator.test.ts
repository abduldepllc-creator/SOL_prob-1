import { describe, expect, it } from "vitest";

import { OWNER_SETTINGS } from "@/config/owner-settings";
import { syntheticTariffData } from "@/data/mock/synthetic-tariffs";
import type { BillLineItemType } from "@/domain/bills/types";
import { investigate, type InvestigateInput, type InvestigatorBill } from "@/domain/investigator/investigate";
import { SPLIT_PARTS, splitMoney, splitUnits, type SplitBill } from "@/domain/investigator/split";
import type { ReadingForUsage } from "@/domain/readings/types";
import { approvedOnly } from "@/domain/tariffs/types";

/** Demo data only: every bill, reading and amount below is synthetic. */

const LESCO = "b1000000-0000-4000-8000-000000000001";
const RESIDENTIAL = "c1000000-0000-4000-8000-000000000001";
const OTHER_CATEGORY = "c1000000-0000-4000-8000-000000000006";
const METER = "f0000000-0000-4000-8000-0000000000a1";

let n = 0;
const rs = (rupees: number) => Math.round(rupees * 100);
type Lines = Partial<Record<BillLineItemType, number>>;
function bill(month: string, opts: { day?: string | null; units?: string | null; lines?: Lines; payable?: number; prev?: string | null; cur?: string | null; estimated?: boolean | null; category?: string | null } = {}): InvestigatorBill {
  const lineItems = Object.entries(opts.lines ?? {}).map(([type, rupees]) => ({ type: type as BillLineItemType, amountPaisa: rs(rupees!) }));
  const sum = lineItems.reduce((s, li) => s + li.amountPaisa, 0);
  return {
    id: `bill-${++n}-${month}`,
    billingMonth: month,
    readingDate: opts.day === undefined ? `${month}-24` : opts.day,
    unitsBilled: opts.units === undefined ? "300.00" : opts.units,
    amountPayablePaisa: opts.payable === undefined ? sum : rs(opts.payable),
    tariffCategoryId: opts.category === undefined ? RESIDENTIAL : opts.category,
    readingEstimated: opts.estimated ?? null,
    registers: [{ register: "total", previousReading: opts.prev === undefined ? "1000.00" : opts.prev, currentReading: opts.cur === undefined ? "1300.00" : opts.cur }],
    lineItems,
  };
}

function run(bills: InvestigatorBill[], target: InvestigatorBill, extra: Partial<InvestigateInput> = {}) {
  const result = investigate({
    billId: target.id,
    bills,
    meters: [{ id: METER, installedAt: "2020-01-01", removedAt: null, multiplier: "1.0000", meteringMode: "standard" }],
    readings: [],
    residentialStatus: null,
    tariff: null,
    ...extra,
  });
  if (!result) throw new Error("bill not found");
  return result;
}
const codes = (fs: { code: string }[]) => fs.map((f) => f.code);
const part = (split: ReturnType<typeof splitMoney>, p: string) => split.parts.find((x) => x.part === p)!.amountPaisa;

// ---------------------------------------------------------------------------
// Worked examples (check them by hand; also written out in docs/phase-4-plan.md)
// ---------------------------------------------------------------------------

describe("worked example 1: a longer bill with full charges", () => {
  // October bill only sets November's start date (24 Oct -> 23 Nov = 30 days; 23 Nov -> 26 Dec = 33 days).
  const oct = bill("2026-10", { day: "2026-10-24", units: "280.00", lines: { energy: 8400 } });
  const nov = bill("2026-11", {
    day: "2026-11-23",
    units: "300.00",
    lines: { energy: 9000, fixed_charges: 200, fpa: 600, taxes: 1500, other: 35 },
  }); // payable Rs 11,335
  const dec = bill("2026-12", {
    day: "2026-12-26",
    units: "363.00",
    lines: { energy: 11616, fixed_charges: 200, fpa: 726, quarterly_adjustment: 100, taxes: 1900, other: 35, arrears: 500 },
    payable: 15102, // Rs 25 more than the lines: "not explained"
  });
  const result = run([oct, nov, dec], dec);
  const previous = result.comparisons[0];

  it("compares units per day: 10 a day before, 11 a day now (+10%), so use alone is not worth checking", () => {
    expect(previous.base.days).toBe(30);
    expect(previous.current.days).toBe(33);
    expect(previous.base.unitsPerDay).toBe("10.00");
    expect(previous.current.unitsPerDay).toBe("11.00");
    expect(previous.unitsPerDayChangePercent).toBe(10);
    expect(codes(previous.findings)).not.toContain("use_change");
  });

  it("marks the 3 extra billing days as worth checking", () => {
    expect(previous.daysChange).toBe(3);
    expect(previous.findings.find((f) => f.code === "days_change")?.level).toBe("worth_checking");
  });

  it("splits the 63 extra units into 30 from the extra days and 33 from more use per day", () => {
    expect(previous.unitsSplit).toEqual({ change: "63.00", fromDays: "30.00", fromUse: "33.00" });
  });

  it("splits Rs 3,767 exactly: days 900, units 990, slab or rate 726, adjustments 226, taxes 400, arrears 500, not explained 25", () => {
    const m = previous.money;
    expect(m.mode).toBe("full");
    expect(m.totalChangePaisa).toBe(rs(3767));
    expect(m.parts).toEqual([
      { part: "billing_days", amountPaisa: rs(900) },
      { part: "units", amountPaisa: rs(990) },
      { part: "slab_or_rate", amountPaisa: rs(726) },
      { part: "fixed_charges", amountPaisa: 0 },
      { part: "adjustments", amountPaisa: rs(226) },
      { part: "taxes", amountPaisa: rs(400) },
      { part: "other_charges", amountPaisa: 0 },
      { part: "arrears_and_credits", amountPaisa: rs(500) },
      { part: "not_explained", amountPaisa: rs(25) },
    ]);
    expect(m.parts.reduce((s, p) => s + p.amountPaisa, 0)).toBe(m.totalChangePaisa);
  });

  it("says the arrears are not new usage", () => {
    const f = result.findings.find((x) => x.code === "arrears")!;
    expect(f.title).toBe("Rs 500 is arrears");
    expect(f.detail).toMatch(/not new electricity use/);
  });
});

describe("worked example 2: no charges entered and an estimated reading", () => {
  const sep = bill("2026-09", { day: "2026-09-24" });
  const oct = bill("2026-10", { day: "2026-10-24", units: "240.00", payable: 7000 }); // 30 days, 8 a day
  const nov = bill("2026-11", { day: "2026-11-23", units: "330.00", payable: 10500, estimated: true }); // 30 days, 11 a day
  const result = run([sep, oct, nov], nov);
  const previous = result.comparisons[0];

  it("explains units and days only and puts the whole Rs 3,500 in not explained", () => {
    expect(previous.money.mode).toBe("units_and_days_only");
    expect(previous.money.limit).toBe("no_energy_line");
    expect(part(previous.money, "not_explained")).toBe(rs(3500));
    expect(previous.money.parts.filter((p) => p.part !== "not_explained").every((p) => p.amountPaisa === 0)).toBe(true);
    expect(codes(result.findings)).toContain("line_items_missing");
  });

  it("finds units per day up 38% (8 -> 11) and 90 more units: worth checking", () => {
    expect(previous.unitsPerDayChangePercent).toBe(38); // 37.5 rounds half away from zero
    expect(previous.unitsSplit).toEqual({ change: "90.00", fromDays: "0.00", fromUse: "90.00" });
    const f = previous.findings.find((x) => x.code === "use_change")!;
    expect(f.level).toBe("worth_checking");
    expect(f.title).toBe("Units per day rose by 38%");
  });

  it("marks the estimated reading as worth checking", () => {
    expect(result.findings.find((f) => f.code === "reading_estimated")?.level).toBe("worth_checking");
    expect(result.worthChecking).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// The split
// ---------------------------------------------------------------------------

describe("splitMoney", () => {
  const sb = (units: string | null, days: number | null, lines: Lines, payable?: number): SplitBill => {
    const lineItems = Object.entries(lines).map(([type, r]) => ({ type: type as BillLineItemType, amountPaisa: rs(r!) }));
    return { unitsBilled: units, days, lineItems, amountPayablePaisa: payable === undefined ? lineItems.reduce((s, l) => s + l.amountPaisa, 0) : rs(payable) };
  };

  it("always has all nine parts in order, adding up exactly, over many synthetic bill pairs", () => {
    let seed = 7;
    const rnd = (max: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % max;
    for (let i = 0; i < 400; i++) {
      const mk = () =>
        sb(`${rnd(900)}.${String(rnd(100)).padStart(2, "0")}`, rnd(4) === 0 ? null : 25 + rnd(15), {
          energy: rnd(30000) + rnd(100) / 100,
          ...(rnd(2) ? { taxes: rnd(4000) } : {}),
          ...(rnd(3) === 0 ? { credit: -rnd(900) } : {}),
          ...(rnd(4) === 0 ? { arrears: rnd(9000) } : {}),
        }, rnd(5) === 0 ? rnd(40000) + 0.37 : undefined);
      const a = mk();
      const b = mk();
      const m = splitMoney(a, b);
      expect(m.parts.map((p) => p.part)).toEqual([...SPLIT_PARTS]);
      expect(m.parts.reduce((s, p) => s + p.amountPaisa, 0)).toBe(m.totalChangePaisa);
      m.parts.forEach((p) => expect(Number.isSafeInteger(p.amountPaisa)).toBe(true));
    }
  });

  it("rounds half away from zero, also for a shorter period", () => {
    // E0 = Rs 100.05, 30 -> 29 days: days part = -10005 / 30 = -333.5 -> -334 paisa
    const m = splitMoney(sb("100.00", 30, { energy: 100.05 }), sb("100.00", 29, { energy: 100.05 }));
    expect(part(m, "billing_days")).toBe(-334);
    expect(part(m, "units")).toBe(334);
    expect(part(m, "slab_or_rate")).toBe(0);
  });

  it("puts a price change at the same units in slab or rate", () => {
    const m = splitMoney(sb("200.00", 30, { energy: 4000 }), sb("200.00", 30, { energy: 4600 }));
    expect([part(m, "billing_days"), part(m, "units"), part(m, "slab_or_rate")]).toEqual([0, 0, rs(600)]);
  });

  it("with unknown days, the units part includes the days and says so", () => {
    const m = splitMoney(sb("300.00", null, { energy: 9000 }), sb("330.00", 33, { energy: 9900 }));
    expect(m.daysIncludedInUnits).toBe(true);
    expect(part(m, "billing_days")).toBe(0);
    expect(part(m, "units")).toBe(rs(900));
  });

  it("cannot split the money when the earlier bill has 0 units or units are missing", () => {
    expect(splitMoney(sb("0.00", 30, { energy: 0 }), sb("50.00", 30, { energy: 500 })).limit).toBe("no_units");
    expect(splitMoney(sb(null, 30, { energy: 900 }), sb("50.00", 30, { energy: 500 })).limit).toBe("no_units");
  });

  it("puts credits and arrears in their own part, never in units", () => {
    const m = splitMoney(sb("200.00", 30, { energy: 4000, credit: -500 }), sb("200.00", 30, { energy: 4000, arrears: 3000 }));
    expect(part(m, "arrears_and_credits")).toBe(rs(3500));
    expect(part(m, "units")).toBe(0);
    expect(part(m, "not_explained")).toBe(0);
  });
});

describe("splitUnits", () => {
  it("is null when days are unknown", () => {
    expect(splitUnits({ unitsBilled: "1", days: null, lineItems: [], amountPayablePaisa: 0 }, { unitsBilled: "2", days: 30, lineItems: [], amountPayablePaisa: 0 })).toBeNull();
  });
  it("adds up exactly after rounding", () => {
    const s = splitUnits({ unitsBilled: "250.00", days: 31, lineItems: [], amountPayablePaisa: 0 }, { unitsBilled: "330.00", days: 30, lineItems: [], amountPayablePaisa: 0 })!;
    expect(s).toEqual({ change: "80.00", fromDays: "-8.06", fromUse: "88.06" });
  });
});

// ---------------------------------------------------------------------------
// Owner limits (decision 3)
// ---------------------------------------------------------------------------

describe("worth checking: the owner's limits", () => {
  const pair = (u0: string, u1: string, d1Day = "2026-11-24") => {
    const a = bill("2026-09", { day: "2026-09-24" });
    const b = bill("2026-10", { day: "2026-10-24", units: u0 });
    const c = bill("2026-11", { day: d1Day, units: u1 });
    return run([a, b, c], c).comparisons[0];
  };

  it("uses the settings file", () => {
    expect(OWNER_SETTINGS.investigator).toMatchObject({ unitsPerDayChangePercent: 20, minimumUnitsChange: 20, billingDaysDifference: 3 });
  });
  it("exactly 20% per day and 20 units: worth checking", () => {
    // 30 days both (24 Sep -> 24 Oct, 24 Oct -> 23 Nov): 100 -> 120 units
    expect(codes(pair("100.00", "120.00", "2026-11-23").findings)).toContain("use_change");
  });
  it("20% per day but fewer than 20 units: not", () => {
    expect(codes(pair("95.00", "114.00", "2026-11-23").findings)).not.toContain("use_change");
  });
  it("more than 20 units but under 20% per day: not", () => {
    expect(codes(pair("300.00", "350.00", "2026-11-23").findings)).not.toContain("use_change");
  });
  it("a fall counts too", () => {
    const f = pair("300.00", "200.00", "2026-11-23").findings.find((x) => x.code === "use_change")!;
    expect(f.title).toBe("Units per day fell by 33%");
  });
  it("a longer period with the same daily use is not a use change", () => {
    // 30 days -> 36 days, 300 -> 360 units: 10 a day both times
    const c = pair("300.00", "360.00", "2026-11-29");
    expect(c.unitsPerDayChangePercent).toBe(0);
    expect(codes(c.findings)).not.toContain("use_change");
    expect(codes(c.findings)).toContain("days_change");
  });
  it("2 days more is not worth checking; 3 is", () => {
    expect(codes(pair("300.00", "300.00", "2026-11-25").findings)).not.toContain("days_change");
    expect(codes(pair("300.00", "300.00", "2026-11-26").findings)).toContain("days_change");
  });
});

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

describe("cases", () => {
  it("first bill: nothing to compare, said plainly", () => {
    const only = bill("2026-11");
    const r = run([only], only);
    expect(r.comparisons).toEqual([]);
    expect(codes(r.findings)).toContain("first_bill");
    expect(r.bill.days).toBeNull();
  });

  it("missing month: compares with the older bill, days unknown, total units used", () => {
    const aug = bill("2026-08", { day: "2026-08-24" });
    const sep = bill("2026-09", { day: "2026-09-24", units: "200.00" });
    const nov = bill("2026-11", { units: "300.00" });
    const c = run([aug, sep, nov], nov).comparisons[0];
    expect(c.missingMonths).toEqual(["2026-10"]);
    expect(c.current.days).toBeNull();
    expect(c.unitsPerDayChangePercent).toBeNull();
    const use = c.findings.find((f) => f.code === "use_change")!;
    expect(use.title).toBe("Units rose by 50%");
    expect(use.detail).toMatch(/billing days are not known/);
    expect(c.findings.find((f) => f.code === "missing_months")?.title).toBe("No bill is saved for October 2026");
  });

  it("same month last year is a second comparison", () => {
    const lastNov = bill("2025-11", { units: "250.00" });
    const oct = bill("2026-10");
    const nov = bill("2026-11");
    const r = run([lastNov, oct, nov], nov);
    expect(r.comparisons.map((c) => c.kind)).toEqual(["previous", "same_month_last_year"]);
    expect(r.comparisons[1].base.billingMonth).toBe("2025-11");
  });

  it("same month last year that is also the previous bill is shown once", () => {
    const lastNov = bill("2025-11");
    const nov = bill("2026-11");
    expect(run([lastNov, nov], nov).comparisons.map((c) => c.kind)).toEqual(["previous"]);
  });

  it("meter replacement: noted, and the reading continuity check is skipped", () => {
    const oct = bill("2026-10", { cur: "5000.00" });
    const nov = bill("2026-11", { prev: "0.00", cur: "290.00" });
    const r = run([oct, nov], nov, {
      meters: [
        { id: METER, installedAt: "2020-01-01", removedAt: "2026-11-10", multiplier: "1.0000", meteringMode: "standard" },
        { id: "new-meter", installedAt: "2026-11-10", removedAt: null, multiplier: "1.0000", meteringMode: "standard" },
      ],
    });
    expect(codes(r.findings)).toContain("meter_replaced");
    expect(codes(r.findings)).not.toContain("reading_changed");
  });

  it("meter replaced during the earlier bill: the comparison says so", () => {
    const sep = bill("2026-09", { day: "2026-09-24" });
    const oct = bill("2026-10", { day: "2026-10-24", units: "115.00", prev: "0.00", cur: "115.00" });
    const nov = bill("2026-11", { day: "2026-11-24", units: "376.00", prev: "115.00", cur: "491.00" });
    const meters = [
      { id: METER, installedAt: "2020-01-01", removedAt: "2026-10-05", multiplier: "1.0000", meteringMode: "standard" as const },
      { id: "new-meter", installedAt: "2026-10-05", removedAt: null, multiplier: "1.0000", meteringMode: "standard" as const },
    ];
    const r = run([sep, oct, nov], nov, { meters });
    expect(codes(r.findings)).not.toContain("meter_replaced"); // not during this bill
    const f = r.comparisons[0].findings.find((x) => x.code === "meter_replaced")!;
    expect(f.title).toBe("The meter was replaced during the October 2026 bill");
  });

  it("corrected reading: the bill starts from a different reading than the last bill ended", () => {
    const oct = bill("2026-10", { cur: "1300.00" });
    const nov = bill("2026-11", { prev: "1280.00", cur: "1580.00" });
    const f = run([oct, nov], nov).findings.find((x) => x.code === "reading_changed")!;
    expect(f.level).toBe("worth_checking"); // Part A, item 1
    expect(f.detail).toMatch(/starts from 1280, but the October 2026 bill ended at 1300/);
  });

  const reading = (id: string, day: string, value: string, supersedesId: string | null = null): ReadingForUsage => ({
    id,
    meterId: METER,
    readAt: `${day}T04:00:00.000Z`,
    kind: "regular",
    status: "confirmed",
    supersedesId,
    values: [{ register: "total", value, rolledOver: false, dialDigits: null }],
  });

  it("corrected own reading in the period: noted, and only the corrected value is used", () => {
    const oct = bill("2026-10", { day: "2026-10-24", cur: "1000.00" });
    const nov = bill("2026-11", { day: "2026-11-24", units: "300.00" });
    const readings = [reading("r1", "2026-10-24", "1000.00"), reading("r2", "2026-11-24", "1350.00"), reading("r3", "2026-11-24", "1300.00", "r2")];
    const r = run([oct, nov], nov, { readings });
    expect(codes(r.findings)).toContain("own_readings_corrected");
    expect(codes(r.findings)).not.toContain("own_readings_differ"); // the corrected 1300 matches the bill
  });

  describe("your own reading on the same date as the bill's reading (Part A, item 2)", () => {
    const oct = bill("2026-10", { day: "2026-10-24", cur: "1000.00" });
    const nov = bill("2026-11", { day: "2026-11-24", prev: "1000.00", cur: "1300.00" });

    it("the limit is kept in owner-settings.ts: more than 5 units", () => {
      expect(OWNER_SETTINGS.investigator.ownReadingDifferenceUnits).toBe(5);
    });

    it("more than 5 units apart on the present reading date: worth checking", () => {
      const f = run([oct, nov], nov, { readings: [reading("r1", "2026-11-24", "1306.00")] }).findings.find((x) => x.code === "own_readings_differ")!;
      expect(f.level).toBe("worth_checking");
      expect(f.title).toBe("Your own reading is different from the bill's reading");
      expect(f.detail).toBe("On 24 Nov 2026 you read 1306; the bill's present reading for that date is 1300 (6 apart).");
    });

    it("exactly 5 units apart: information only", () => {
      const f = run([oct, nov], nov, { readings: [reading("r1", "2026-11-24", "1295.00")] }).findings.find((x) => x.code === "own_readings_differ")!;
      expect(f.level).toBe("info");
      expect(f.title).toBe("Your own reading is slightly different from the bill's reading");
    });

    it("5.01 units apart: worth checking (exact decimals, no rounding)", () => {
      const f = run([oct, nov], nov, { readings: [reading("r1", "2026-11-24", "1305.01")] }).findings.find((x) => x.code === "own_readings_differ")!;
      expect(f.level).toBe("worth_checking");
    });

    it("the same value: no finding", () => {
      const r = run([oct, nov], nov, { readings: [reading("r1", "2026-11-24", "1300.00"), reading("r2", "2026-10-24", "1000.00")] });
      expect(codes(r.findings)).not.toContain("own_readings_differ");
    });

    it("a reading on a different date is not compared, however far apart", () => {
      const r = run([oct, nov], nov, { readings: [reading("r1", "2026-11-23", "1400.00")] });
      expect(codes(r.findings)).not.toContain("own_readings_differ");
    });

    it("the start date is compared with the bill's previous reading", () => {
      const f = run([oct, nov], nov, { readings: [reading("r1", "2026-10-24", "990.00")] }).findings.find((x) => x.code === "own_readings_differ")!;
      expect(f.level).toBe("worth_checking");
      expect(f.detail).toBe("On 24 Oct 2026 you read 990; the bill's previous reading for that date is 1000 (10 apart).");
    });

    it("a reading of a different meter is not compared", () => {
      const other = { ...reading("r1", "2026-11-24", "50.00"), meterId: "another-meter" };
      expect(codes(run([oct, nov], nov, { readings: [other] }).findings)).not.toContain("own_readings_differ");
    });

    it("after a meter replacement the start date is not compared", () => {
      const meters = [
        { id: METER, installedAt: "2020-01-01", removedAt: "2026-11-10", multiplier: "1.0000", meteringMode: "standard" as const },
        { id: "new-meter", installedAt: "2026-11-10", removedAt: null, multiplier: "1.0000", meteringMode: "standard" as const },
      ];
      const r = run([oct, nov], nov, { meters, readings: [reading("r1", "2026-10-24", "990.00")] });
      expect(codes(r.findings)).not.toContain("own_readings_differ");
    });
  });

  describe("a different starting reading (Part A, item 1)", () => {
    it("is worth checking when the previous month's bill ended elsewhere", () => {
      const oct = bill("2026-10", { cur: "1290.00" });
      const nov = bill("2026-11", { prev: "1300.00", cur: "1600.00" });
      const f = run([oct, nov], nov).findings.find((x) => x.code === "reading_changed")!;
      expect(f.level).toBe("worth_checking");
      expect(run([oct, nov], nov).worthChecking).toBe(true);
    });

    it("is not raised when the readings join up", () => {
      const oct = bill("2026-10", { cur: "1300.00" });
      const nov = bill("2026-11", { prev: "1300.00", cur: "1600.00" });
      expect(codes(run([oct, nov], nov).findings)).not.toContain("reading_changed");
    });

    it("is not raised when the previous month's bill is missing", () => {
      const sep = bill("2026-09", { cur: "900.00" });
      const nov = bill("2026-11", { prev: "1300.00", cur: "1600.00" });
      expect(codes(run([sep, nov], nov).findings)).not.toContain("reading_changed");
    });
  });

  it("missing reading: worth checking", () => {
    const oct = bill("2026-10");
    const nov = bill("2026-11", { prev: null, units: null });
    const f = run([oct, nov], nov).findings.find((x) => x.code === "reading_missing")!;
    expect(f.level).toBe("worth_checking");
    expect(f.detail).toMatch(/units billed, the previous or present meter reading/);
  });

  it("an answered 'read from the meter' is not flagged", () => {
    const oct = bill("2026-10");
    const nov = bill("2026-11", { estimated: false });
    expect(codes(run([oct, nov], nov).findings)).not.toContain("reading_estimated");
  });

  it("credits: listed, and a missing credit next month is explained, not called usage", () => {
    const oct = bill("2026-10", { day: "2026-10-24" });
    const nov = bill("2026-11", { day: "2026-11-23", lines: { energy: 9000, credit: -500 } }); // 30 days
    const dec = bill("2026-12", { day: "2026-12-23", lines: { energy: 9000 } }); // 30 days
    expect(run([oct, nov, dec], nov).findings.find((f) => f.code === "credits")?.title).toBe("Rs 500 of credits");
    const c = run([oct, nov, dec], dec).comparisons[0];
    expect(part(c.money, "arrears_and_credits")).toBe(rs(500));
    expect(part(c.money, "units")).toBe(0);
  });

  it("a charge type on only one bill is pointed out", () => {
    const oct = bill("2026-10", { lines: { energy: 9000, taxes: 1500 } });
    const nov = bill("2026-11", { lines: { energy: 9000 } });
    const f = run([oct, nov], nov).comparisons[0].findings.find((x) => x.code === "line_type_missing")!;
    expect(f.detail).toMatch(/^This bill has no tax line/);
  });

  it("never names an appliance or accuses anyone", () => {
    const oct = bill("2026-10", { units: "100.00", lines: { energy: 3000 } });
    const nov = bill("2026-11", { units: "400.00", prev: "900.00", lines: { energy: 15000, arrears: 4000 }, estimated: true });
    const r = run([oct, nov], nov, { residentialStatus: "protected", tariff: { data: approvedOnly(syntheticTariffData()), providerId: LESCO, connectionCategoryId: RESIDENTIAL } });
    const text = JSON.stringify(r).toLowerCase();
    for (const word of ["theft", "steal", "fault", "tamper", "overbill", "fraud", "air condition", " ac ", "heater", "fridge", "pump"]) {
      expect(text).not.toContain(word);
    }
    [...r.findings, ...r.comparisons.flatMap((c) => c.findings)].forEach((f) => expect(f.title.length).toBeGreaterThan(0));
  });
});

describe("slab, status and tariff notes (synthetic tariffs)", () => {
  const tariff = { data: approvedOnly(syntheticTariffData()), providerId: LESCO, connectionCategoryId: RESIDENTIAL };

  it("slab changed (unprotected limits 100/200/300/400)", () => {
    const oct = bill("2026-10", { units: "190.00" });
    const nov = bill("2026-11", { units: "210.00" });
    const f = run([oct, nov], nov, { residentialStatus: "unprotected", tariff }).comparisons[0].findings.find((x) => x.code === "slab_changed")!;
    expect(f.detail).toMatch(/slab 101–200 units; this bill is in the slab 201–300 units/);
  });

  it("no slab note without a confirmed status, or on a time-of-use bill", () => {
    const oct = bill("2026-10", { units: "190.00" });
    const nov = bill("2026-11", { units: "210.00" });
    expect(codes(run([oct, nov], nov, { tariff }).comparisons[0].findings)).not.toContain("slab_changed");
    const tou = { ...nov, registers: [{ register: "peak" as const, previousReading: "1", currentReading: "2" }] };
    expect(codes(run([oct, tou], tou, { residentialStatus: "unprotected", tariff }).comparisons[0].findings)).not.toContain("slab_changed");
  });

  it("protected: above 200 units for the first time", () => {
    const oct = bill("2026-10", { units: "180.00" });
    const nov = bill("2026-11", { units: "230.00" });
    const f = run([oct, nov], nov, { residentialStatus: "protected", tariff }).comparisons[0].findings.find((x) => x.code === "protected_limit")!;
    expect(f.title).toBe("This bill is above 200 units for the first time in this comparison");
    expect(f.detail).toMatch(/past 6 months.*S\.R\.O\. 46\(I\)\/2026/);
  });

  it("lifeline: above 100 units", () => {
    const oct = bill("2026-10", { units: "90.00" });
    const nov = bill("2026-11", { units: "120.00" });
    expect(codes(run([oct, nov], nov, { residentialStatus: "lifeline", tariff }).comparisons[0].findings)).toContain("lifeline_limit");
  });

  it("tariff changed between the bills (SYNTHETIC-A -> SYNTHETIC-B on 1 Feb 2026)", () => {
    const jan = bill("2026-01", { day: "2026-01-24" });
    const feb = bill("2026-02", { day: "2026-02-24" });
    const f = run([jan, feb], feb, { tariff }).comparisons[0].findings.find((x) => x.code === "tariff_changed")!;
    expect(f.detail).toBe("A new approved tariff (SYNTHETIC-B) started on 1 Feb 2026. Its rates can differ from the one before (SYNTHETIC-A).");
  });

  it("tariff category changed", () => {
    const oct = bill("2026-10");
    const nov = bill("2026-11", { category: OTHER_CATEGORY });
    expect(codes(run([oct, nov], nov).comparisons[0].findings)).toContain("category_changed");
  });
});
