import type { MeteringMode, ResidentialStatus } from "@/domain/connections/types";
import { TARIFF_TERMS } from "@/domain/investigator/tariff-terms";
import { divRound, scaledToDecimal } from "@/domain/readings/usage";
import { toScaledBigInt } from "@/domain/shared/decimal";
import type { TariffSlabMethod } from "@/domain/tariffs/types";

/**
 * Usage simulator (Phase 4B), pure. One appliance, as it is used now and after
 * a change the user types. Arithmetic on what the user typed, never a
 * measurement. Exact: units are kept in hundredths (BigInt) and rounded once
 * per appliance figure, half away from zero.
 *
 * Units of one appliance = quantity × watts × share of time at full power ×
 * hours a day × days ÷ 1000 (one figure per register: total, or peak and
 * off-peak for a time-of-use meter).
 *
 * Nothing here prices units: rupees always come from the estimate engine, as
 * the full estimate before minus the full estimate after (never units × rate).
 */

export type SimUnits = { kind: "total"; total: string } | { kind: "time_of_use"; peak: string; offPeak: string };

/** How the appliance is used, already checked. Hours are kept in hundredths. */
export interface ApplianceUse {
  quantity: number;
  watts: number;
  /** Share of the time it runs at full power, 1–100 (%). 100 = always at full power (an upper limit). */
  fullPowerPercent: number;
  days: number;
  hours: { kind: "total"; total: bigint } | { kind: "time_of_use"; peak: bigint; offPeak: bigint };
}

export interface ApplianceChange {
  name: string;
  now: ApplianceUse;
  after: ApplianceUse;
}

export type StartScenario = "low" | "likely" | "high" | "bill";

/** The starting point: the forecast's low, likely and high figures, or one bill. */
export interface StartFigure {
  scenario: StartScenario;
  units: SimUnits;
}

export interface ScenarioResult {
  scenario: StartScenario;
  before: SimUnits;
  after: SimUnits;
  beforeTotal: string;
  afterTotal: string;
  /** after − before, signed. Negative = fewer units. */
  changeTotal: string;
}

export interface Simulation {
  applianceNow: SimUnits;
  applianceAfter: SimUnits;
  /** after − now, per register, signed. */
  change: SimUnits;
  changeTotal: string;
  scenarios: ScenarioResult[];
}

// ---------------------------------------------------------------------------
// Limits on what can be typed
// ---------------------------------------------------------------------------

export const SIM_LIMITS = {
  maxQuantity: 100,
  maxWatts: 20000,
  maxHours: 24,
  maxNameLength: 40,
} as const;

export type SimField =
  | "name"
  | `${"now" | "after"}.${"quantity" | "watts" | "fullPowerPercent" | "days" | "hours" | "peak" | "offPeak"}`
  | "now";

export type SimErrors = Partial<Record<SimField, string>>;

/** Raw form values (query string). The "after" values are optional: blank = the same as now. */
export interface RawChange {
  name?: string;
  quantity?: string;
  watts?: string;
  fullPowerPercent?: string;
  days?: string;
  hours?: string;
  peak?: string;
  offPeak?: string;
  quantity2?: string;
  watts2?: string;
  fullPowerPercent2?: string;
  days2?: string;
  hours2?: string;
  peak2?: string;
  offPeak2?: string;
}

const INTEGER = /^\d{1,6}$/;
const HOURS = /^\d{1,2}(\.\d{1,2})?$/;

function wholeNumber(value: string | undefined, min: number, max: number): number | null {
  const v = (value ?? "").trim().replace(/,/g, "");
  if (!INTEGER.test(v)) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
}

function hoursValue(value: string | undefined): bigint | null {
  const v = (value ?? "").trim();
  if (!HOURS.test(v)) return null;
  const h = toScaledBigInt(v, 2);
  return h <= BigInt(SIM_LIMITS.maxHours) * 100n ? h : null;
}

const blank = (v: string | undefined) => v === undefined || v.trim() === "";

/**
 * Checks the typed values. "Reject impossible hours": each figure 0–24 a day, and peak plus off-peak at most 24.
 * Days run from 0 to the days in the starting period. Watts are always typed by the user (no invented examples).
 */
export function parseChange(raw: RawChange, ctx: { meteringMode: MeteringMode; maxDays: number }): { ok: true; change: ApplianceChange } | { ok: false; errors: SimErrors } {
  const errors: SimErrors = {};
  const name = (raw.name ?? "").trim() || "Appliance";
  if (name.length > SIM_LIMITS.maxNameLength) errors.name = `Use ${SIM_LIMITS.maxNameLength} characters or fewer.`;

  const read = (side: "now" | "after", fallback: ApplianceUse | null): ApplianceUse | null => {
    const s = side === "now" ? "" : "2";
    const pick = (key: "quantity" | "watts" | "fullPowerPercent" | "days" | "hours" | "peak" | "offPeak") => raw[`${key}${s}` as keyof RawChange];
    const field = (key: string) => `${side}.${key}` as SimField;
    const keep = <T,>(key: "quantity" | "watts" | "fullPowerPercent" | "days" | "hours" | "peak" | "offPeak", parse: () => T | null, from: T | undefined, message: string): T | null => {
      if (side === "after" && blank(pick(key)) && from !== undefined) return from;
      const v = parse();
      if (v === null) errors[field(key)] = message;
      return v;
    };
    const quantity = keep("quantity", () => wholeNumber(pick("quantity"), 0, SIM_LIMITS.maxQuantity), fallback?.quantity, `Enter how many, from 0 to ${SIM_LIMITS.maxQuantity}.`);
    const watts = keep(
      "watts",
      () => wholeNumber(pick("watts"), 1, SIM_LIMITS.maxWatts),
      fallback?.watts,
      `Type the watts from the appliance's label or manual, from 1 to ${SIM_LIMITS.maxWatts.toLocaleString("en-US")}.`,
    );
    const fullPowerPercent = blank(pick("fullPowerPercent")) && !fallback
      ? 100
      : keep("fullPowerPercent", () => wholeNumber(pick("fullPowerPercent"), 1, 100), fallback?.fullPowerPercent, "Enter a share from 1 to 100 (%).");
    const days = keep("days", () => wholeNumber(pick("days"), 0, ctx.maxDays), fallback?.days, `Enter days from 0 to ${ctx.maxDays} (the days in this billing period).`);
    const hoursMsg = `Hours a day must be from 0 to ${SIM_LIMITS.maxHours}, e.g. 8 or 7.5.`;
    let hours: ApplianceUse["hours"] | null = null;
    if (ctx.meteringMode === "time_of_use") {
      const fb = fallback?.hours.kind === "time_of_use" ? fallback.hours : undefined;
      const peak = keep("peak", () => hoursValue(pick("peak")), fb?.peak, hoursMsg);
      const offPeak = keep("offPeak", () => hoursValue(pick("offPeak")), fb?.offPeak, hoursMsg);
      if (peak !== null && offPeak !== null) {
        if (peak + offPeak > BigInt(SIM_LIMITS.maxHours) * 100n) errors[field("offPeak")] = "Peak and off-peak hours together cannot be more than 24 a day.";
        else hours = { kind: "time_of_use", peak, offPeak };
      }
    } else {
      const fb = fallback?.hours.kind === "total" ? fallback.hours.total : undefined;
      const total = keep("hours", () => hoursValue(pick("hours")), fb, hoursMsg);
      if (total !== null) hours = { kind: "total", total };
    }
    if (quantity === null || watts === null || fullPowerPercent === null || days === null || hours === null) return null;
    return { quantity, watts, fullPowerPercent, days, hours };
  };

  const now = read("now", null);
  const after = now ? read("after", now) : null;
  if (!now || !after || Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, change: { name, now, after } };
}

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

type Hundredths = { total: bigint } | { peak: bigint; offPeak: bigint };

/** quantity × watts × share% × hours(hundredths) × days ÷ 10^5 = hundredths of a unit (kWh), rounded once. */
function registerHundredths(use: ApplianceUse, hours: bigint): bigint {
  return divRound(BigInt(use.quantity) * BigInt(use.watts) * BigInt(use.fullPowerPercent) * hours * BigInt(use.days), 100_000n);
}

function applianceHundredths(use: ApplianceUse): Hundredths {
  return use.hours.kind === "total"
    ? { total: registerHundredths(use, use.hours.total) }
    : { peak: registerHundredths(use, use.hours.peak), offPeak: registerHundredths(use, use.hours.offPeak) };
}

const dec = (v: bigint) => scaledToDecimal(v, 2);

function toUnits(h: Hundredths): SimUnits {
  return "total" in h ? { kind: "total", total: dec(h.total) } : { kind: "time_of_use", peak: dec(h.peak), offPeak: dec(h.offPeak) };
}

function fromUnits(u: SimUnits): Hundredths {
  return u.kind === "total" ? { total: toScaledBigInt(u.total, 2) } : { peak: toScaledBigInt(u.peak, 2), offPeak: toScaledBigInt(u.offPeak, 2) };
}

const sumH = (h: Hundredths) => ("total" in h ? h.total : h.peak + h.offPeak);

/** Units of one appliance use, for showing ("now" and "after"). */
export function applianceUnits(use: ApplianceUse): SimUnits {
  return toUnits(applianceHundredths(use));
}

export type SimulateOutcome = { ok: true; simulation: Simulation } | { ok: false; errors: SimErrors };

/**
 * Before = the starting figure; after = before − the appliance now + the appliance after, per register. "Savings can
 * never exceed the starting units": the appliance's current use must fit inside every starting figure (per register),
 * so no "after" figure can fall below zero.
 */
export function simulate(start: readonly StartFigure[], change: ApplianceChange): SimulateOutcome {
  const now = applianceHundredths(change.now);
  const after = applianceHundredths(change.after);
  const errors: SimErrors = {};
  for (const fig of start) {
    const base = fromUnits(fig.units);
    if ("total" in base !== "total" in now) throw new Error("The starting units and the appliance use different registers.");
    const over =
      "total" in base && "total" in now
        ? now.total > base.total
        : "peak" in base && "peak" in now && (now.peak > base.peak || now.offPeak > base.offPeak);
    if (over) {
      const label = fig.scenario === "bill" ? "the bill" : `the ${fig.scenario} forecast`;
      errors.now =
        `As typed, this appliance uses ${dec(sumH(now))} units now, more than the ${dec(sumH(base))} units of ${label}` +
        `${"peak" in base ? " (peak or off-peak)" : ""}. A change cannot save more than the home uses. Check the watts, hours and days.`;
      break;
    }
  }
  if (errors.now) return { ok: false, errors };

  const scenarios = start.map((fig): ScenarioResult => {
    const base = fromUnits(fig.units);
    const next: Hundredths =
      "total" in base && "total" in now && "total" in after
        ? { total: base.total - now.total + after.total }
        : {
            peak: (base as { peak: bigint }).peak - (now as { peak: bigint }).peak + (after as { peak: bigint }).peak,
            offPeak: (base as { offPeak: bigint }).offPeak - (now as { offPeak: bigint }).offPeak + (after as { offPeak: bigint }).offPeak,
          };
    return {
      scenario: fig.scenario,
      before: toUnits(base),
      after: toUnits(next),
      beforeTotal: dec(sumH(base)),
      afterTotal: dec(sumH(next)),
      changeTotal: dec(sumH(next) - sumH(base)),
    };
  });
  const diff: Hundredths =
    "total" in now && "total" in after
      ? { total: after.total - now.total }
      : { peak: (after as { peak: bigint }).peak - (now as { peak: bigint }).peak, offPeak: (after as { offPeak: bigint }).offPeak - (now as { offPeak: bigint }).offPeak };
  return {
    ok: true,
    simulation: { applianceNow: toUnits(now), applianceAfter: toUnits(after), change: toUnits(diff), changeTotal: dec(sumH(diff)), scenarios },
  };
}

// ---------------------------------------------------------------------------
// Slab limits and status
// ---------------------------------------------------------------------------

export interface SlabCrossing {
  scenario: StartScenario;
  limit: number;
  direction: "up" | "down";
  text: string;
}

const fmt = (u: string) => u.replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");

/**
 * A change crosses a slab limit L when before ≤ L < after (up) or after ≤ L < before (down). Protected limits at or
 * above 200 are left to the status note (above 200 the estimate uses unprotected rates).
 */
export function slabCrossings(
  scenarios: readonly ScenarioResult[],
  slabs: { limits: readonly number[]; method: TariffSlabMethod } | null,
  status: ResidentialStatus | null,
): SlabCrossing[] {
  if (!slabs) return [];
  const out: SlabCrossing[] = [];
  for (const s of scenarios) {
    const b = toScaledBigInt(s.beforeTotal, 2);
    const a = toScaledBigInt(s.afterTotal, 2);
    for (const limit of slabs.limits) {
      if (status === "protected" && limit >= Number(TARIFF_TERMS.protected.maxUnits)) continue;
      const l = BigInt(limit) * 100n;
      const range = `${fmt(s.beforeTotal)} → ${fmt(s.afterTotal)} units`;
      if (b <= l && l < a) {
        const effect = slabs.method === "whole_slab" ? "all the units are charged at the higher slab’s rate" : `the units above ${limit} are charged at the higher slab’s rate`;
        out.push({ scenario: s.scenario, limit, direction: "up", text: `Goes above the ${limit}-unit slab limit (${range}). With this tariff, above ${limit} units ${effect}.` });
      } else if (a <= l && l < b) {
        const effect = slabs.method === "whole_slab" ? "all the units are charged at the lower slab’s rate" : `no units are charged at the rate above ${limit}`;
        out.push({ scenario: s.scenario, limit, direction: "down", text: `Drops to ${limit} units or below (${range}). With this tariff, at ${limit} units or below ${effect}.` });
      }
    }
  }
  return out;
}

/**
 * Status notes. The estimate always keeps the user's current status: a month below a limit does not change it.
 * Going above a limit uses the existing estimate rules (protected above 200 units uses unprotected rates; lifeline
 * above 100 units gets no estimate).
 */
export function statusNotes(scenarios: readonly ScenarioResult[], status: ResidentialStatus | null): string[] {
  if (!status) return [];
  const P = BigInt(TARIFF_TERMS.protected.maxUnits) * 100n;
  const L = BigInt(TARIFF_TERMS.lifeline.maxUnits) * 100n;
  const before = scenarios.map((s) => toScaledBigInt(s.beforeTotal, 2));
  const after = scenarios.map((s) => toScaledBigInt(s.afterTotal, 2));
  const anyAfter = (f: (v: bigint) => boolean) => after.some(f);
  /** A lower figure that ends at or below the limit. */
  const fallsTo = (limit: bigint) => after.some((v, i) => v <= limit && v < before[i]);
  const out: string[] = [];
  if (status === "protected") {
    if (anyAfter((v) => v > P)) {
      out.push("Above 200 units, this estimate uses unprotected rates for the month (the same rule as the forecast). Protected status covers up to 200 units a month.");
    }
    if (before.some((v, i) => v > P && after[i] <= P)) {
      out.push("At 200 units or below, the estimate uses your protected rates again. Your status is kept as protected.");
    }
  }
  if (status === "unprotected" && fallsTo(P)) {
    out.push(
      `Using 200 units or less for one month does not make you protected. ${TARIFF_TERMS.protected.rule} This estimate keeps your status: unprotected.`,
    );
  }
  if (status !== "lifeline" && fallsTo(L)) {
    out.push(`One month at 100 units or less does not give lifeline status. ${TARIFF_TERMS.lifeline.rule} This estimate keeps your current status.`);
  }
  if (status === "lifeline" && anyAfter((v) => v > L)) {
    out.push("Lifeline status covers up to 100 units a month. Above that, no estimate is shown, so the rupees for that figure are left out.");
  }
  return out;
}
