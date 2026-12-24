import { OWNER_SETTINGS } from "@/config/owner-settings";
import type { MeteringMode, ResidentialStatus } from "@/domain/connections/types";
import type { ConfidenceLevel } from "@/domain/forecast/forecast";
import { TARIFF_TERMS } from "@/domain/investigator/tariff-terms";
import { daysBetween, formatDayKey, type DateKey, type MonthKey } from "@/domain/shared/time";
import type { TariffSlabMethod } from "@/domain/tariffs/types";

import { MAX_DISMISS_COUNT, type AlertDismissalRecord } from "./types";

/**
 * In-app alerts (Phase 4C), pure. Worked out from the facts of one connection each time a page opens; nothing here
 * is stored. Every alert has a stable key (type, cycle or bill, event), a severity (higher = worse) and calm words:
 * what happened, why it matters, one next step. The limits are the owner's (src/config/owner-settings.ts); the rules
 * and what "worse" means for each type are in docs/phase-4-plan.md (Phase 4C).
 */

const LIMITS = OWNER_SETTINGS.alerts;

export type AlertType = "reading_due" | "bill_due" | "use_increase" | "limit" | "budget" | "forecast_change";

export interface Alert {
  key: string;
  type: AlertType;
  connectionId: string;
  /** Higher = worse. A dismissed alert returns (once) only at a higher severity. */
  severity: number;
  title: string;
  /** What happened. */
  what: string;
  /** Why it matters. */
  why: string;
  /** One next step. */
  next: { label: string; href: string };
  /** Set when the alert rests on a forecast with low confidence. */
  confidenceNote: string | null;
}

export interface AlertFacts {
  connectionId: string;
  /** Asia/Karachi date of the moment the page opens. */
  today: DateKey;
  meteringMode: MeteringMode | null;
  /** Confirmed by the user; null = not confirmed (no limit alerts). */
  status: ResidentialStatus | null;
  /** The current cycle, when it has a start on the meter in place now. */
  cycle: {
    start: DateKey;
    /** The next reading date for this cycle (confirmed by the user, or suggested from past bills), or null. */
    nextReadingDate: DateKey | null;
    /** True when the user confirmed (saved) the next reading date. */
    nextReadingDateSaved: boolean;
    /** Units since the start, from the user's confirmed readings (corrections applied); null before a reading. */
    unitsSoFar: number | null;
  } | null;
  /** This cycle's forecast; null when there is none. */
  forecast: {
    low: number;
    likely: number;
    high: number;
    /** Days from the cycle start to the next reading date. */
    cycleDays: number;
    confidence: { level: ConfidenceLevel; reason: string };
  } | null;
  /** The likely forecast as it stood 7 days ago (same cycle), or null. */
  forecastWeekAgo: { likely: number; asOf: DateKey } | null;
  /** Slab limits of the approved tariff for this cycle (standard meters with a confirmed status), or null. */
  slabs: { limits: readonly number[]; method: TariffSlabMethod } | null;
  /** The newest bill. */
  lastBill: {
    id: string;
    billingMonth: MonthKey;
    dueDate: DateKey | null;
    amountPayablePaisa: number | null;
    amountAfterDueDatePaisa: number | null;
    units: number | null;
    /** Billing days (from the bill before's reading date); null when not known. */
    days: number | null;
  } | null;
  budget: { id: string; units: number } | null;
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const whole = (n: number) => Math.round(n).toLocaleString("en-PK");
const oneDecimal = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-PK", { maximumFractionDigits: 1 });
const rupees = (paisa: number) =>
  `Rs ${(paisa / 100).toLocaleString("en-PK", { minimumFractionDigits: paisa % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
const monthName = (m: MonthKey) => {
  const [y, mm] = m.split("-").map(Number);
  return `${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][mm - 1]} ${y}`;
};
const inDays = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

function confidenceNote(f: NonNullable<AlertFacts["forecast"]>): string | null {
  return f.confidence.level === "low" ? `This forecast has low confidence: ${f.confidence.reason}` : null;
}

const link = (path: string, connectionId: string) => `${path}?connection=${connectionId}`;

// ---------------------------------------------------------------------------
// Rules, one per type
// ---------------------------------------------------------------------------

function readingDue(f: AlertFacts): Alert | null {
  const date = f.cycle?.nextReadingDate;
  if (!f.cycle || !date) return null;
  const days = daysBetween(f.today, date);
  if (days < 0 || days > LIMITS.daysBefore) return null;
  return {
    key: `reading_due:${f.cycle.start}:${date}`,
    type: "reading_due",
    connectionId: f.connectionId,
    severity: days === 0 ? 2 : 1,
    title: days === 0 ? "Meter reading expected today" : `Meter reading expected ${inDays(days)}`,
    what: f.cycle.nextReadingDateSaved
      ? `Your next meter reading is expected on ${formatDayKey(date)}, the date you confirmed for this cycle.`
      : `Your next meter reading is expected around ${formatDayKey(date)}, going by the reading dates on your past bills.`,
    why: "A reading of your own on the same day lets you check the reading printed on your next bill.",
    next: { label: "Record a reading", href: link("/readings", f.connectionId) },
    confidenceNote: null,
  };
}

function billDue(f: AlertFacts): Alert | null {
  const bill = f.lastBill;
  if (!bill?.dueDate) return null;
  const days = daysBetween(f.today, bill.dueDate);
  // Not shown before the window opens, nor once the due date is `hidePassedDueAfterDays` or more days past.
  if (days > LIMITS.daysBefore || -days >= LIMITS.hidePassedDueAfterDays) return null;
  const name = `${monthName(bill.billingMonth)} bill`;
  const amount = bill.amountPayablePaisa !== null ? ` (${rupees(bill.amountPayablePaisa)} within the due date)` : "";
  const after = bill.amountAfterDueDatePaisa !== null ? `the bill shows ${rupees(bill.amountAfterDueDatePaisa)} after the due date` : "the amount after the due date printed on the bill may apply";
  const common = { key: `bill_due:${bill.id}`, type: "bill_due" as const, connectionId: f.connectionId, confidenceNote: null, next: { label: "Open the bill", href: `/bills/${bill.id}` } };
  if (days < 0) {
    return {
      ...common,
      severity: 3,
      title: "The bill’s due date has passed",
      what: `The due date of your ${name} was ${formatDayKey(bill.dueDate)}. BijliWise does not record payments, so it cannot tell whether it has been paid.`,
      why: `If it has not been paid yet, ${after}.`,
      next: { label: "Open the bill (dismiss this if it is paid)", href: `/bills/${bill.id}` },
    };
  }
  return {
    ...common,
    severity: days === 0 ? 2 : 1,
    title: days === 0 ? "Bill due today" : `Bill due ${inDays(days)}`,
    what: `Your ${name} is due on ${formatDayKey(bill.dueDate)}${amount}.`,
    why: `After the due date, ${after}.`,
  };
}

function increaseAlert(f: AlertFacts): Alert | null {
  const fc = f.forecast;
  const bill = f.lastBill;
  if (!f.cycle || !fc || !bill || bill.units === null || bill.days === null || bill.days <= 0 || bill.units <= 0 || fc.cycleDays <= 0) return null;
  // Units a day: likely ÷ cycle days against bill units ÷ bill days, in whole numbers (units kept in hundredths).
  const now = fc.likely * 100 * bill.days;
  const before = Math.round(bill.units * 100) * fc.cycleDays;
  const percentFloor = Math.floor(((now - before) * 100) / before);
  if (percentFloor < LIMITS.increasePercent) return null;
  const nowPerDay = fc.likely / fc.cycleDays;
  const billPerDay = bill.units / bill.days;
  return {
    key: `use_increase:${f.cycle.start}`,
    type: "use_increase",
    connectionId: f.connectionId,
    severity: Math.floor(percentFloor / LIMITS.increasePercent),
    title: "Use is higher than on your last bill",
    what:
      `This cycle you are likely to use about ${oneDecimal(nowPerDay)} units a day, ${Math.round(((now - before) * 100) / before)}% more than ` +
      `the ${oneDecimal(billPerDay)} a day on your ${monthName(bill.billingMonth)} bill (compared per day, so a longer cycle is not counted as more use).`,
    why: "More units a day means a higher bill, and it can move the cycle into a higher slab.",
    next: { label: "See the forecast", href: link("/forecast", f.connectionId) },
    confidenceNote: confidenceNote(fc),
  };
}

type LimitKind = "slab" | "protected" | "lifeline";

function limitAlert(f: AlertFacts): Alert | null {
  if (!f.cycle || f.meteringMode !== "standard" || !f.status) return null;
  const protectedMax = Number(TARIFF_TERMS.protected.maxUnits);
  const lifelineMax = Number(TARIFF_TERMS.lifeline.maxUnits);
  const candidates: { limit: number; kind: LimitKind }[] = [];
  for (const l of f.slabs?.limits ?? []) {
    if (f.status === "protected" && l >= protectedMax) continue;
    if (f.status === "lifeline" && l >= lifelineMax) continue;
    // A slab limit counts only when the last bill was at or below it (being above it is usual otherwise).
    if (f.lastBill?.units != null && f.lastBill.units > l) continue;
    candidates.push({ limit: l, kind: "slab" });
  }
  if (f.status === "protected") candidates.push({ limit: protectedMax, kind: "protected" });
  if (f.status === "lifeline") candidates.push({ limit: lifelineMax, kind: "lifeline" });

  const so = f.cycle.unitsSoFar;
  const fc = f.forecast;
  let best: { limit: number; kind: LimitKind; severity: number } | null = null;
  for (const c of candidates) {
    const severity =
      so !== null && so > c.limit
        ? 3
        : fc && fc.likely > c.limit
          ? 2
          : fc && fc.likely >= c.limit - (c.limit * LIMITS.nearLimitPercent) / 100
            ? 1
            : 0;
    if (severity && (!best || severity > best.severity || (severity === best.severity && c.limit > best.limit))) best = { ...c, severity };
  }
  if (!best) return null;
  const { limit, kind, severity } = best;
  const name = kind === "protected" ? "the 200-unit protected limit" : kind === "lifeline" ? "the 100-unit lifeline limit" : `the ${whole(limit)}-unit slab limit`;
  const title =
    severity === 3 ? `Above ${name}` : severity === 2 ? `Likely to go above ${name}` : `Close to ${name}`;
  // The numbers (units so far, forecast) are shown once for the connection, so the words here do not repeat them.
  const what =
    severity === 3
      ? `The units used so far this cycle are already above ${whole(limit)}.`
      : severity === 2
        ? `The likely forecast for this cycle is above ${whole(limit)} units.`
        : `The likely forecast for this cycle is within ${LIMITS.nearLimitPercent}% below ${whole(limit)} units.`;
  const why =
    kind === "protected"
      ? `${TARIFF_TERMS.protected.rule} Above 200 units in a month, the estimate uses unprotected rates for that month.`
      : kind === "lifeline"
        ? `${TARIFF_TERMS.lifeline.rule} Above 100 units in a month, lifeline rates do not apply, so no estimate is shown.`
        : f.slabs?.method === "telescopic"
          ? `With this tariff, the units above ${whole(limit)} are charged at the next slab’s rate.`
          : `With this tariff, above ${whole(limit)} units all the cycle’s units are charged at the next slab’s rate.`;
  return {
    key: `limit:${f.cycle.start}:${limit}`,
    type: "limit",
    connectionId: f.connectionId,
    severity,
    title,
    what,
    why,
    next: { label: "See the forecast", href: link("/forecast", f.connectionId) },
    confidenceNote: severity < 3 && fc ? confidenceNote(fc) : null,
  };
}

function budgetAlert(f: AlertFacts): Alert | null {
  const b = f.budget;
  if (!f.cycle || !b) return null;
  const so = f.cycle.unitsSoFar;
  const fc = f.forecast;
  const exceeded = so !== null && so > b.units;
  const likely = !exceeded && fc !== null && fc.likely > b.units;
  if (!exceeded && !likely) return null;
  return {
    key: `budget:${f.cycle.start}:${b.id}`,
    type: "budget",
    connectionId: f.connectionId,
    severity: exceeded ? 2 : 1,
    title: exceeded ? "Unit budget exceeded" : "Unit budget likely to be exceeded",
    what: exceeded
      ? `The units used so far this cycle are more than your budget of ${whole(b.units)} units.`
      : `The likely forecast for this cycle is above your budget of ${whole(b.units)} units.`,
    why: exceeded
      ? "It is useful to know early. Your budget starts again with the next cycle."
      : "You set this budget to keep your use in view. There is still time in this cycle.",
    next: { label: "See your budget", href: link("/budget", f.connectionId) },
    confidenceNote: likely && fc ? confidenceNote(fc) : null,
  };
}

function slabIndex(units: number, limits: readonly number[]): number {
  return limits.filter((l) => units > l).length;
}

function forecastChange(f: AlertFacts): Alert | null {
  const fc = f.forecast;
  const before = f.forecastWeekAgo;
  if (!f.cycle || !fc || !before || before.likely <= 0) return null;
  const rule = LIMITS.forecastChange;
  const diff = fc.likely - before.likely;
  const size = Math.abs(diff) >= rule.minimumUnits && Math.abs(diff) * 100 >= rule.percent * before.likely;
  const newSlab = rule.orNewSlab && f.slabs !== null && slabIndex(fc.likely, f.slabs.limits) !== slabIndex(before.likely, f.slabs.limits);
  if (!size && !newSlab) return null;
  const week = Math.floor(daysBetween(f.cycle.start, f.today) / rule.atMostEveryDays);
  const percent = Math.round((Math.abs(diff) * 100) / before.likely);
  return {
    key: `forecast_change:${f.cycle.start}:w${week}`,
    type: "forecast_change",
    connectionId: f.connectionId,
    severity: size && newSlab ? 2 : 1,
    title: diff > 0 ? "Forecast went up" : "Forecast went down",
    what:
      `Your likely forecast is now ${whole(fc.likely)} units, ${diff > 0 ? "up" : "down"} from ${whole(before.likely)} on ${formatDayKey(before.asOf)} ` +
      `(${diff > 0 ? "+" : "−"}${whole(Math.abs(diff))} units, ${percent}%)${newSlab ? ", and it is now in a different slab" : ""}.`,
    why: "The forecast follows your latest readings, so the expected units and charges for this cycle have changed.",
    next: { label: "See the forecast", href: link("/forecast", f.connectionId) },
    confidenceNote: confidenceNote(fc),
  };
}

/** Every alert of one connection, before dismissals, in a fixed order. */
export function connectionAlerts(f: AlertFacts): Alert[] {
  let budget = budgetAlert(f);
  let limit = limitAlert(f);
  // A budget equal to the limit named by the limit alert would say the same thing twice, so there is one alert. The
  // two always agree on how serious it is (both use the same units so far and forecast against the same number).
  if (budget && limit && f.budget && limit.key.endsWith(`:${f.budget.units}`)) {
    limit = { ...limit, what: `${limit.what} This is also your unit budget.` };
    budget = null;
  }
  return [billDue(f), readingDue(f), budget, limit, increaseAlert(f), forecastChange(f)].filter((a): a is Alert => a !== null);
}

// ---------------------------------------------------------------------------
// Dismissals
// ---------------------------------------------------------------------------

export interface VisibleAlert extends Alert {
  /** True when it was dismissed before and came back because it got worse. */
  returned: boolean;
}

/**
 * Hides dismissed alerts. A dismissed alert comes back once (`maxReturnsAfterDismiss`), only at a higher severity;
 * dismissed again, it stays hidden.
 */
export function applyDismissals(alerts: readonly Alert[], dismissals: readonly Pick<AlertDismissalRecord, "connectionId" | "alertKey" | "severity" | "dismissCount">[]): VisibleAlert[] {
  const out: VisibleAlert[] = [];
  for (const a of alerts) {
    const d = dismissals.find((x) => x.connectionId === a.connectionId && x.alertKey === a.key);
    if (!d) out.push({ ...a, returned: false });
    else if (d.dismissCount <= LIMITS.maxReturnsAfterDismiss && d.dismissCount < MAX_DISMISS_COUNT && a.severity > d.severity) out.push({ ...a, returned: true });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Grouping
// ---------------------------------------------------------------------------

export interface AlertGroup {
  connectionId: string;
  nickname: string;
  /** The cycle's facts, shown once for the connection so the alerts do not repeat them. */
  summary: { unitsSoFar: number | null; forecast: { low: number; likely: number; high: number } | null };
  /** Said once for the group when any of its alerts rests on a low-confidence forecast. */
  confidenceNote: string | null;
  alerts: VisibleAlert[];
}

/** One group per connection that has alerts; the low-confidence note is said once per group. */
export function groupAlerts(
  connection: { id: string; nickname: string },
  facts: Pick<AlertFacts, "cycle" | "forecast">,
  alerts: readonly VisibleAlert[],
): AlertGroup | null {
  if (alerts.length === 0) return null;
  const note = alerts.map((a) => a.confidenceNote).find((n) => n !== null) ?? null;
  const usesForecast = alerts.some((a) => a.type !== "bill_due" && a.type !== "reading_due");
  return {
    connectionId: connection.id,
    nickname: connection.nickname,
    summary: {
      unitsSoFar: usesForecast ? (facts.cycle?.unitsSoFar ?? null) : null,
      forecast: usesForecast && facts.forecast ? { low: facts.forecast.low, likely: facts.forecast.likely, high: facts.forecast.high } : null,
    },
    confidenceNote: note,
    alerts: alerts.map((a) => ({ ...a, confidenceNote: null })),
  };
}
