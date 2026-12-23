import { describe, expect, it } from "vitest";

import { budgetStatus, type BudgetInput } from "@/domain/budget/budget";

const input = (overrides: Partial<BudgetInput> = {}): BudgetInput => ({
  budgetUnits: 300,
  unitsSoFar: 140,
  daysMeasured: 14,
  daysLeft: 16,
  forecast: { low: 250, likely: 280, high: 290 },
  ...overrides,
});

describe("unit budget", () => {
  it("on track: used so far, days left and the daily units to stay within", () => {
    const s = budgetStatus(input());
    expect(s).toMatchObject({ state: "on_track", usedSoFar: 140, remaining: 160, daysLeft: 16, dailyAllowance: 10, usedPerDay: 10, closestTarget: null });
    expect(s.detail).toMatch(/use about 10 units a day for the 16 days left \(so far: 10 units a day\)/);
  });

  it("may go over when only the high forecast is above the budget", () => {
    expect(budgetStatus(input({ forecast: { low: 250, likely: 280, high: 330 } })).state).toBe("may_go_over");
  });

  it("likely over when the likely forecast is above the budget", () => {
    const s = budgetStatus(input({ forecast: { low: 260, likely: 320, high: 360 } }));
    expect(s.state).toBe("likely_over");
    expect(s.headline).toBe("Likely over budget: about 320 units.");
  });

  it("can no longer be met when even the low forecast is over: says so kindly with the closest realistic target", () => {
    const s = budgetStatus(input({ budgetUnits: 200, forecast: { low: 236, likely: 280, high: 320 } }));
    expect(s).toMatchObject({ state: "cannot_meet", closestTarget: 236, dailyAllowance: null });
    expect(s.headline).toBe("This budget is out of reach for this cycle.");
    expect(s.detail).toMatch(/closest realistic target for this cycle is about 236 units\. Your budget starts again with the next cycle\./);
  });

  it("already exceeded: no daily allowance, the closest realistic target, and no blame", () => {
    const s = budgetStatus(input({ budgetUnits: 120, forecast: { low: 250, likely: 280, high: 320 } }));
    expect(s).toMatchObject({ state: "exceeded", remaining: 0, dailyAllowance: null, closestTarget: 250 });
    expect(s.detail).toMatch(/140 units are already used, more than your budget of 120 units\. That happens/);
    expect(`${s.headline} ${s.detail}`).not.toMatch(/fail|bad|should have/i);
  });

  it("already exceeded without a forecast: the target is what is already used", () => {
    expect(budgetStatus(input({ budgetUnits: 120, forecast: null }))).toMatchObject({ state: "exceeded", closestTarget: 140 });
  });

  it("no forecast yet: still shows used, remaining and the daily allowance", () => {
    const s = budgetStatus(input({ forecast: null, daysMeasured: 2, unitsSoFar: 20, daysLeft: 28 }));
    expect(s).toMatchObject({ state: "no_forecast", remaining: 280, dailyAllowance: 10 });
    expect(s.detail).toMatch(/A forecast appears once there is enough data/);
  });

  it("the cycle has ended: met or exceeded", () => {
    expect(budgetStatus(input({ daysLeft: 0, unitsSoFar: 290 })).state).toBe("met");
    expect(budgetStatus(input({ daysLeft: 0, unitsSoFar: 310 })).state).toBe("exceeded");
  });
});
