import { peakHoursFor, type PeakHoursInfo } from "@/data/reference/peak-hours";
import type { Repositories } from "@/data/repositories";
import type { MeteringMode, ResidentialStatus } from "@/domain/connections/types";
import {
  parseChange,
  simulate,
  slabCrossings,
  statusNotes,
  type RawChange,
  type SimErrors,
  type Simulation,
  type SlabCrossing,
  type StartFigure,
  type StartScenario,
} from "@/domain/simulator/simulate";
import { addDays, daysBetween, type DateKey, type MonthKey } from "@/domain/shared/time";
import { slabLimits, type EstimateOutcome, type NotIncludedItem } from "@/domain/tariffs/estimate";
import { approvedOnly } from "@/domain/tariffs/types";
import { err, ok, type Result } from "@/types/result";

import { meterCovers, unitsFromBill, type EstimateService } from "./estimate-service";

/**
 * Usage simulator (Phase 4B). Every call checks the signed-in user: another
 * user's connection is "not found". Nothing is saved: the typed change lives
 * in the page address only. Rupees come from the estimate engine for the
 * whole starting figure before and after the change (full estimate before
 * minus full estimate after), never units × a rate.
 */
export interface SimulatorServiceDependencies {
  repos: Pick<Repositories, "connections" | "bills" | "meters" | "tariffs">;
  estimates: Pick<EstimateService, "forecastCycle" | "estimate">;
  /** Defaults to process.env.NODE_ENV === "production". */
  isProduction?: () => boolean;
}

export interface StartPoint {
  source: "forecast" | "bill";
  /** Why the last bill is used (no forecast for this cycle); null for a forecast. */
  whyBill: string | null;
  bill: { id: string; billingMonth: MonthKey } | null;
  meterId: string;
  meteringMode: MeteringMode;
  /** The reading period the figures cover; null when its start is not known. */
  period: { start: DateKey; end: DateKey } | null;
  billingMonth: MonthKey;
  /** The day whose tariff gives the slab limits (the period's last day). */
  slabDay: DateKey;
  /** Days of the period; the most days a change can cover. */
  maxDays: number;
  figures: StartFigure[];
}

/** One tariff version's full estimate before and after (paisa, before taxes). Change = before − after. */
export interface VersionChange {
  code: string;
  beforePaisa: number;
  afterPaisa: number;
  /** Positive = lower estimate after the change. */
  savingPaisa: number;
  /**
   * True when both estimates are "at least" figures because of the same lower-bound line (the time-of-use fixed
   * charge without an MDI), counted the same before and after. The change is still full estimate minus full estimate.
   */
  atLeast: boolean;
  /** True when the period is long enough that the estimate moves some units to the next bill (same rule as the estimate page). */
  carriedForward: boolean;
}

export type ScenarioMoney = { scenario: StartScenario; status: "rupees"; versions: VersionChange[] } | { scenario: StartScenario; status: "units_only"; reason: string };

export interface SimulationResult {
  simulation: Simulation;
  crossings: SlabCrossing[];
  notes: string[];
  money: ScenarioMoney[];
  notIncluded: NotIncludedItem[];
}

export interface SimulatorView {
  connections: { id: string; nickname: string }[];
  connection: { id: string; nickname: string } | null;
  residentialStatus: ResidentialStatus | null;
  start: StartPoint | null;
  /** Why there is no starting point (no forecast and no usable bill). */
  noStart: string | null;
  /** Time-of-use meters: the provider's sourced peak hours for the period's months (information only). */
  peakHours: PeakHoursInfo | null;
  /** Null until the form is sent. */
  result: { status: "invalid"; errors: SimErrors } | ({ status: "ok" } & SimulationResult) | null;
  synthetic: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Days a change may cover when the bill's period is not known (one month). */
const DAYS_WHEN_PERIOD_UNKNOWN = 31;

export function createSimulatorService({ repos, estimates, isProduction = () => process.env.NODE_ENV === "production" }: SimulatorServiceDependencies) {
  /** This cycle's forecast (low, likely, high); else the newest bill with units, saying which one and why. */
  async function startPoint(userId: string, connectionId: string): Promise<Result<{ start: StartPoint | null; noStart: string | null; synthetic: boolean }>> {
    const fc = await estimates.forecastCycle(userId, connectionId);
    if (!fc.ok && fc.error.code !== "UNAVAILABLE") return fc;
    const { cycle, forecast, charges } = fc.ok ? fc.value : { cycle: null, forecast: null, charges: null };
    if (cycle?.state === "estimate" && forecast?.status === "forecast" && charges && cycle.meter) {
      return ok({
        synthetic: cycle?.synthetic ?? false,
        noStart: null,
        start: {
          source: "forecast",
          whyBill: null,
          bill: null,
          meterId: cycle.meter.id,
          meteringMode: cycle.meter.meteringMode,
          period: { start: cycle.start.date, end: cycle.nextReadingDate },
          billingMonth: cycle.billingMonth,
          slabDay: addDays(cycle.nextReadingDate, -1),
          maxDays: daysBetween(cycle.start.date, cycle.nextReadingDate),
          figures: charges.map((c) => ({ scenario: c.scenario, units: c.units })),
        },
      });
    }
    const whyBill = !fc.ok
      ? `There is no forecast for this cycle: ${fc.error.message}`
      : forecast?.status === "insufficient"
        ? `There is no forecast for this cycle yet: ${forecast.message}`
        : cycle?.state === "estimate"
          ? "There is no forecast for this cycle yet."
          : "There is no forecast for this cycle yet: it needs a reading after your last bill and your next reading date.";

    const bills = (await repos.bills.list(userId, { connectionId })).sort((a, b) => b.billingMonth.localeCompare(a.billingMonth));
    const meters = await repos.meters.listByConnection(userId, connectionId);
    for (const bill of bills) {
      if (!bill.readingDate) continue;
      const previous = bills.find((b) => b.billingMonth < bill.billingMonth && b.readingDate !== null);
      const period = previous?.readingDate && previous.readingDate < bill.readingDate ? { start: previous.readingDate, end: bill.readingDate } : null;
      const meter = period
        ? meters.find((m) => meterCovers(m, period.start, period.end))
        : meters.find((m) => meterCovers(m, bill.readingDate!, bill.readingDate!));
      const units = meter ? unitsFromBill(bill, meter) : null;
      if (!meter || !units) continue;
      return ok({
        synthetic: cycle?.synthetic ?? false,
        noStart: null,
        start: {
          source: "bill",
          whyBill,
          bill: { id: bill.id, billingMonth: bill.billingMonth },
          meterId: meter.id,
          meteringMode: meter.meteringMode,
          period,
          billingMonth: bill.billingMonth,
          slabDay: addDays(bill.readingDate, -1),
          maxDays: period ? daysBetween(period.start, period.end) : DAYS_WHEN_PERIOD_UNKNOWN,
          figures: [{ scenario: "bill", units }],
        },
      });
    }
    return ok({
      synthetic: cycle?.synthetic ?? false,
      start: null,
      noStart: `${whyBill} No saved bill has a reading date and its units either. Add your last bill, or a reading, to start.`,
    });
  }

  /** Full estimate of one set of units for the starting period. */
  async function price(userId: string, connectionId: string, start: StartPoint, units: StartFigure["units"]): Promise<Result<EstimateOutcome>> {
    if (!start.period) {
      return ok({ status: "unavailable", reason: "period_unknown", message: "The reading date of the bill before this one is needed to price this period." });
    }
    return estimates.estimate(userId, { connectionId, meterId: start.meterId, period: start.period, billingMonth: start.billingMonth, units });
  }

  /** Rupees for one figure: before and after per tariff version, or why only units are shown. */
  function money(scenario: StartScenario, before: EstimateOutcome, after: EstimateOutcome): ScenarioMoney {
    const unitsOnly = (reason: string): ScenarioMoney => ({ scenario, status: "units_only", reason });
    if (before.status === "unavailable") return unitsOnly(before.message);
    if (after.status === "unavailable") return unitsOnly(`After the change: ${after.message}`);
    if (before.coverage || after.coverage) return unitsOnly("Approved tariffs do not cover every day of this period, so the rupee change cannot be worked out.");
    const versions: VersionChange[] = [];
    for (const b of before.estimates) {
      for (const ref of [b, ...b.sameAs]) {
        const a = after.estimates.find((e) => e.version.id === ref.version.id || e.sameAs.some((s) => s.version.id === ref.version.id));
        if (!a) return unitsOnly("The estimate before and after the change use different tariffs, so they cannot be compared.");
        const floor = (e: typeof b) => JSON.stringify(e.lines.filter((l) => l.atLeast).map((l) => [l.kind, l.label, l.amountPaisa]));
        if ((b.atLeast || a.atLeast) && floor(b) !== floor(a)) {
          return unitsOnly("Part of this estimate is only a minimum (“at least”) and it differs before and after, so the rupee change cannot be worked out.");
        }
        versions.push({
          code: ref.version.code,
          beforePaisa: b.chargesBeforeTaxesPaisa,
          afterPaisa: a.chargesBeforeTaxesPaisa,
          savingPaisa: b.chargesBeforeTaxesPaisa - a.chargesBeforeTaxesPaisa,
          atLeast: b.atLeast || a.atLeast,
          carriedForward: b.carriedForwardUnits !== null || a.carriedForwardUnits !== null,
        });
      }
    }
    return { scenario, status: "rupees", versions };
  }

  return {
    async view(userId: string, request: { connectionId?: string; change?: RawChange | null } = {}): Promise<Result<SimulatorView>> {
      if (!userId) return err("UNAUTHENTICATED", "Sign in to use the simulator.");
      const all = await repos.connections.listByUser(userId);
      const connections = all.map((c) => ({ id: c.id, nickname: c.nickname }));
      if (request.connectionId !== undefined && !UUID.test(request.connectionId)) return err("NOT_FOUND", "Connection not found.");
      const connection = request.connectionId ? all.find((c) => c.id === request.connectionId) : (all.find((c) => c.status === "active") ?? all[0]);
      if (request.connectionId && !connection) return err("NOT_FOUND", "Connection not found.");
      const empty = { connections, residentialStatus: null, start: null, result: null, synthetic: false, peakHours: null };
      if (!connection) return ok({ ...empty, connection: null, noStart: null });

      const sp = await startPoint(userId, connection.id);
      if (!sp.ok) return sp;
      const { start, noStart, synthetic } = sp.value;
      const peakHours = start?.meteringMode === "time_of_use" ? peakHoursFor(connection.providerId, monthsOf(start)) : null;
      const base = {
        connections,
        connection: { id: connection.id, nickname: connection.nickname },
        residentialStatus: connection.residentialStatus,
        start,
        noStart,
        synthetic,
        peakHours,
      };
      if (!start || !request.change) return ok({ ...base, result: null });

      const parsed = parseChange(request.change, { meteringMode: start.meteringMode, maxDays: start.maxDays });
      if (!parsed.ok) return ok({ ...base, result: { status: "invalid", errors: parsed.errors } });
      const sim = simulate(start.figures, parsed.change);
      if (!sim.ok) return ok({ ...base, result: { status: "invalid", errors: sim.errors } });
      const simulation = sim.simulation;

      // Slab limits of the tariff in force on the period's last day (standard meters only: time-of-use rates have no slabs).
      const status = connection.residentialStatus;
      let slabs = null;
      if (start.meteringMode === "standard" && status) {
        const data = await repos.tariffs.loadForProvider(connection.providerId);
        if (!(data.synthetic && isProduction())) {
          slabs = slabLimits(approvedOnly(data), { providerId: connection.providerId, categoryId: connection.tariffCategoryId, rateClass: status, day: start.slabDay });
        }
      }

      const moneyRows: ScenarioMoney[] = [];
      let notIncluded: NotIncludedItem[] = [];
      for (const s of simulation.scenarios) {
        const before = await price(userId, connection.id, start, s.before);
        const after = await price(userId, connection.id, start, s.after);
        if (!before.ok || !after.ok) {
          const e = !before.ok ? before.error : (after as Extract<typeof after, { ok: false }>).error;
          if (e.code === "NOT_FOUND" || e.code === "UNAUTHENTICATED") return err(e.code, e.message);
          moneyRows.push({ scenario: s.scenario, status: "units_only", reason: e.message });
          continue;
        }
        moneyRows.push(money(s.scenario, before.value, after.value));
        if (after.value.status === "estimated" && notIncluded.length === 0) notIncluded = after.value.notIncluded;
        else if (before.value.status === "estimated" && notIncluded.length === 0) notIncluded = before.value.notIncluded;
      }

      return ok({
        ...base,
        result: {
          status: "ok",
          simulation,
          crossings: slabCrossings(simulation.scenarios, slabs, status),
          notes: statusNotes(simulation.scenarios, status),
          money: moneyRows,
          notIncluded,
        },
      });
    },
  };
}

export type SimulatorService = ReturnType<typeof createSimulatorService>;

/** Calendar months (1–12) the starting period touches; the billing month when the period is not known. */
function monthsOf(start: StartPoint): number[] {
  if (!start.period) return [Number(start.billingMonth.slice(5, 7))];
  const months: number[] = [];
  let y = Number(start.period.start.slice(0, 4));
  let m = Number(start.period.start.slice(5, 7));
  const endY = Number(start.period.end.slice(0, 4));
  const endM = Number(start.period.end.slice(5, 7));
  while (y < endY || (y === endY && m <= endM)) {
    months.push(m);
    m = m === 12 ? 1 : m + 1;
    if (m === 1) y += 1;
  }
  return months;
}
