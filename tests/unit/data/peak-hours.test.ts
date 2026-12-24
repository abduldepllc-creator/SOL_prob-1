import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { peakHoursFor, peakHoursSchedule } from "@/data/reference/peak-hours";
import { PROVIDERS } from "@/data/reference/providers";

const LESCO = "b1000000-0000-4000-8000-000000000001";
const KE = "b1000000-0000-4000-8000-000000000002";

describe("peak hours (display only, from docs/tariff-review-2026.md §0b)", () => {
  it("distribution companies: by season, December to February wrapping the year end", () => {
    expect(peakHoursFor(LESCO, [12, 1])).toEqual({
      periods: [{ months: "Dec–Feb", hours: "5 PM to 9 PM" }],
      source: "S.R.O. 41–51(I)/2026, Annex-V Part-I item 10 (the distribution companies' tariff notices)",
      note: "The notices say the hours are “to be duly adjusted in case of day light time saving”.",
    });
    expect(peakHoursFor(LESCO, [10, 11])!.periods).toEqual([{ months: "Sep–Nov", hours: "6 PM to 10 PM" }]);
    expect(peakHoursFor(LESCO, [11, 12])!.periods).toEqual([
      { months: "Dec–Feb", hours: "5 PM to 9 PM" },
      { months: "Sep–Nov", hours: "6 PM to 10 PM" },
    ]);
    expect(peakHoursFor(LESCO, [7])!.periods).toEqual([{ months: "Jun–Aug", hours: "7 PM to 11 PM" }]);
  });

  it("K-Electric has its own hours", () => {
    expect(peakHoursFor(KE, [10])!.periods).toEqual([{ months: "Apr–Oct", hours: "6:30 PM to 10:30 PM" }]);
    expect(peakHoursFor(KE, [1])!.periods).toEqual([{ months: "Nov–Mar", hours: "6 PM to 10 PM" }]);
    expect(peakHoursFor(KE, [1])!.source).toBe("K-Electric's published tariff structure");
  });

  it("every listed provider has a schedule; an unknown one has none", () => {
    for (const p of PROVIDERS) expect(peakHoursSchedule(p.id), p.code).not.toBeNull();
    expect(peakHoursFor("b1000000-0000-4000-8000-000000000099", [1])).toBeNull();
  });

  it("matches the sourced findings recorded in the tariff review", () => {
    const doc = readFileSync("docs/tariff-review-2026.md", "utf8");
    expect(doc).toContain("Dec–Feb 5 PM–9 PM; Mar–May 6 PM–10 PM; Jun–Aug 7 PM–11 PM; Sep–Nov 6 PM–10 PM");
    expect(doc).toContain("April–October 6:30 PM–10:30 PM; November–March 6:00 PM–10:00 PM");
  });
});
