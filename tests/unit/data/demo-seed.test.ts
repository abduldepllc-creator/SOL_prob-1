import { describe, expect, it } from "vitest";

import { createDemoSeed, DEMO_NEW_HOME_METER_ID } from "@/data/mock/seed";
import { effectiveReadings } from "@/domain/readings/usage";
import { addDays, toDateKey } from "@/domain/shared/time";

// The demo bills' printed readings must agree with the demo meter readings, on any seed date.
const HOME = "e0000000-0000-4000-8000-000000000001";
const PARENTS = "e0000000-0000-4000-8000-000000000002";

function seedOn(day: string) {
  return createDemoSeed({ hashPassword: () => "x", protectReferenceNumber: () => ({}) as never, now: () => new Date(`${day}T06:00:00.000Z`) });
}

/** Seed dates across a year, including month ends and the 24th (the demo bills' reading day). */
const SEED_DAYS = Array.from({ length: 60 }, (_, i) => addDays("2026-01-01", i * 6 + (i % 5)));

describe("demo seed: bills agree with readings", () => {
  it.each(SEED_DAYS)("seeded on %s", (day) => {
    const state = seedOn(day);
    for (const connectionId of [HOME, PARENTS]) {
      const bills = state.bills.filter((b) => b.connectionId === connectionId).sort((a, b) => a.billingMonth.localeCompare(b.billingMonth));
      const readings = effectiveReadings(state.readings.filter((r) => r.connectionId === connectionId));
      expect(bills.length).toBeGreaterThan(0);
      for (const [i, bill] of bills.entries()) {
        const meterId = connectionId === HOME && bill.readingDate! >= state.meters.find((m) => m.id === DEMO_NEW_HOME_METER_ID)!.installedAt! ? DEMO_NEW_HOME_METER_ID : null;
        const sameMeter = readings.filter((r) => (meterId ? r.meterId === meterId : connectionId === PARENTS || r.meterId !== DEMO_NEW_HOME_METER_ID));
        for (const register of bill.registers) {
          const value = Number(register.currentReading);
          const at = (r: (typeof readings)[number]) => Number(r.values.find((v) => v.register === register.register)!.value);
          const before = sameMeter.filter((r) => toDateKey(Date.parse(r.readAt)) < bill.readingDate!).at(-1);
          const after = sameMeter.find((r) => toDateKey(Date.parse(r.readAt)) > bill.readingDate!);
          // The printed present reading lies between the readings either side of the bill's reading date.
          if (before) expect(value).toBeGreaterThanOrEqual(Math.floor(at(before)));
          if (after) expect(value).toBeLessThanOrEqual(Math.ceil(at(after)));
          // Consecutive bills on the same meter chain: this bill's previous reading is the last bill's present one.
          const previousBill = bills[i - 1];
          const previousRegister = previousBill?.registers.find((r) => r.register === register.register);
          if (previousRegister && Number(register.previousReading) !== 0) expect(register.previousReading).toBe(previousRegister.currentReading);
          expect(Number(register.currentReading)).toBeGreaterThanOrEqual(Number(register.previousReading));
        }
        const units = bill.registers.reduce((s, r) => s + Number(r.currentReading) - Number(r.previousReading), 0);
        expect(Number(bill.unitsBilled)).toBe(units);
      }
    }
  });
});
