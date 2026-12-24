import { describe, expect, it } from "vitest";

import { OWNER_SETTINGS } from "@/config/owner-settings";

/** The owner's limits are recorded in one file (Phase 4 decisions and the 2026-12-25 additions). */
describe("owner settings", () => {
  it("investigator limits", () => {
    expect(OWNER_SETTINGS.investigator).toEqual({
      unitsPerDayChangePercent: 20,
      minimumUnitsChange: 20,
      billingDaysDifference: 3,
      ownReadingDifferenceUnits: 5,
    });
  });

  it("forecast alert limit, recorded for later: 10% AND 20 units, or a new slab, at most once a week", () => {
    expect(OWNER_SETTINGS.alerts.forecastChange).toEqual({ percent: 10, minimumUnits: 20, orNewSlab: true, atMostEveryDays: 7 });
  });
});
