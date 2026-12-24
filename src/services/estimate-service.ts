import type { Repositories } from "@/data/repositories";
import type { BillRecord } from "@/domain/bills/types";
import type { MeterRecord, MeterRegisterKind } from "@/domain/connections/types";
import { forecastUnits, type ForecastOutcome, type UsagePeriod } from "@/domain/forecast/forecast";
import { forecastWarnings } from "@/domain/forecast/warnings";
import type { Provider } from "@/domain/providers/types";
import { computeIntervals, effectiveReadings, registerDifference } from "@/domain/readings/usage";
import type { ReadingValue } from "@/domain/readings/types";
import { addDays, daysBetween, isDateKey, toDateKey, toMonthKey, type DateKey, type MonthKey } from "@/domain/shared/time";
import { add, format, mul, mustScaled, roundTo, sub, type Scaled } from "@/domain/tariffs/arithmetic";
import { estimateBill, slabLimits, type EstimateInput, type EstimateOutcome } from "@/domain/tariffs/estimate";
import { approvedOnly, type TariffAdjustment, type TariffData, type TariffSource, type TariffVersion, type TaxRule } from "@/domain/tariffs/types";
import { validateDeep } from "@/lib/validation";
import { estimateRequestSchema } from "@/lib/validation/estimate-schemas";
import { err, ok, type Result } from "@/types/result";

/**
 * Bill estimates (Phase 3). Every call checks the signed-in user; another
 * user's connection, meter or bill is "not found".
 *
 * Only APPROVED tariff rows are ever passed to the engine (and the engine
 * checks again). With the Supabase adapter, row level security already hides
 * everything else from the user's credentials.
 *
 * Synthetic tariff data (mock adapter) is refused in production, on top of
 * the mock adapter itself being refused there.
 *
 * The current-cycle estimate prices the usage measured so far. The forecast
 * (forecastCycle) projects the cycle's units first, then prices the low,
 * likely and high figures separately with the same engine: a higher slab can
 * change the total sharply, so the charges are never scaled from one figure.
 */
export interface EstimateServiceDependencies {
  repos: Pick<Repositories, "connections" | "meters" | "tariffCategories" | "tariffs" | "bills" | "readings" | "providers" | "nextReadings">;
  /** Current time (ms). Injected for tests. */
  now?: () => number;
  /** Defaults to process.env.NODE_ENV === "production". */
  isProduction?: () => boolean;
}

/** One register's reading value at the start of the cycle. */
export interface CycleRegisterValue {
  register: MeterRegisterKind;
  value: string;
}

export interface CycleStart {
  date: DateKey;
  values: CycleRegisterValue[];
  /** bill: the last bill's printed present reading and reading date; user: entered on the estimate screen. */
  source: "bill" | "user";
  bill: { id: string; billingMonth: MonthKey } | null;
}

export interface CycleUsage {
  /** Latest confirmed reading of the same meter after the start date. */
  latest: { readingId: string; date: DateKey; values: CycleRegisterValue[] };
  /** Units since the start, multiplier applied, 2 decimals. */
  units: EstimateInput["units"];
  totalUnits: string;
  days: number;
}

export interface CycleRequest {
  startDate?: string;
  startTotal?: string;
  startPeak?: string;
  startOffPeak?: string;
  nextReadingDate?: string;
}

interface CycleBase {
  connection: { id: string; nickname: string; providerName: string | null; providerCode: string | null };
  meter: { id: string; serialNumber: string | null; meteringMode: MeterRecord["meteringMode"]; multiplier: string; installedAt: string | null } | null;
  today: DateKey;
  /** True when the tariff data is the made-up development data. */
  synthetic: boolean;
}

export type CycleView = CycleBase &
  (
    | { state: "no_meter" }
    | { state: "needs_start"; reason: "no_bill" | "bill_without_reading"; lastBill: { id: string; billingMonth: MonthKey } | null; error: string | null }
    | { state: "meter_changed"; start: CycleStart }
    | { state: "needs_reading"; start: CycleStart }
    | { state: "reading_conflict"; start: CycleStart; latest: CycleUsage["latest"]; registers: MeterRegisterKind[] }
    | { state: "needs_next_date"; start: CycleStart; usage: CycleUsage; suggestedNextReadingDate: DateKey; error: string | null }
    | {
        state: "estimate";
        start: CycleStart;
        usage: CycleUsage;
        nextReadingDate: DateKey;
        /** True when this date is the one saved for the cycle (shown on the dashboard until a new bill starts a new cycle). */
        nextReadingDateSaved: boolean;
        billingMonth: MonthKey;
        outcome: EstimateOutcome;
      }
  );

export type ForecastScenario = "low" | "likely" | "high";

export interface ScenarioCharges {
  scenario: ForecastScenario;
  units: EstimateInput["units"];
  totalUnits: number;
  outcome: EstimateOutcome;
}

export interface ForecastView {
  cycle: CycleView;
  /** Null until the cycle has a start, usage and a confirmed next reading date (except "needs_reading", which says which reading is needed). */
  forecast: ForecastOutcome | null;
  /** Charges for each scenario; null without a forecast. */
  charges: ScenarioCharges[] | null;
  /** Neutral notes near a slab limit or the protected / lifeline limits. */
  warnings: string[];
}

export interface TariffOverview {
  synthetic: boolean;
  providers: {
    provider: Provider;
    versions: (TariffVersion & { source: TariffSource | null })[];
    adjustments: (TariffAdjustment & { source: TariffSource | null })[];
  }[];
  taxRules: (TaxRule & { source: TariffSource | null })[];
}

/** Longest reading period the estimate screen accepts (two billing months). */
export const MAX_CYCLE_DAYS = 62;
const READING_VALUE = /^\d{1,10}(\.\d{1,2})?$/;

export interface BacktestComparison {
  versionCode: string;
  /** Energy and fixed charges only: adjustments and taxes are not compared. */
  estimatedPaisa: number;
  billedPaisa: number | null;
  differencePaisa: number | null;
  atLeast: boolean;
}

export interface BacktestView {
  outcome: EstimateOutcome;
  comparisons: BacktestComparison[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const unavailable = (reason: Extract<EstimateOutcome, { status: "unavailable" }>["reason"], message: string): EstimateOutcome => ({
  status: "unavailable",
  reason,
  message,
});

/** Whether one meter was in place on every day of [start, end] (its closing reading may be dated its removal day). */
export function meterCovers(meter: MeterRecord, start: string, end: string): boolean {
  return (meter.installedAt === null || meter.installedAt <= start) && (meter.removedAt === null || end <= meter.removedAt);
}

export function createEstimateService({ repos, now = Date.now, isProduction = () => process.env.NODE_ENV === "production" }: EstimateServiceDependencies) {
  /** Approved rows only; synthetic data never in production. */
  async function tariffData(providerId: string): Promise<Result<TariffData>> {
    const data = await repos.tariffs.loadForProvider(providerId);
    if (data.synthetic && isProduction()) return err("UNAVAILABLE", "Synthetic tariff data cannot be used in production.");
    return ok(approvedOnly(data));
  }

  async function run(userId: string, connectionId: string, meter: MeterRecord, request: Omit<EstimateInput, "providerId" | "category" | "connection" | "meteringMode">) {
    const connection = await repos.connections.getById(userId, connectionId);
    if (!connection.ok) return connection;
    const category = await repos.tariffCategories.getById(connection.value.tariffCategoryId);
    if (!category) return err("NOT_FOUND", "Connection not found.");
    if (!meterCovers(meter, request.period.start, request.period.end)) {
      return ok(
        unavailable("meter_changed", "The meter was replaced during this period. Each meter is estimated separately, using its own readings."),
      );
    }
    const data = await tariffData(connection.value.providerId);
    if (!data.ok) return data;
    const c = connection.value;
    return ok(
      estimateBill(data.value, {
        ...request,
        providerId: c.providerId,
        category: { id: category.id, sector: category.sector },
        connection: {
          meterType: c.meterType,
          sanctionedLoadKw: c.sanctionedLoadKw,
          residentialStatus: c.residentialStatus,
          isPrepaid: c.isPrepaid,
          hasNetMetering: c.hasNetMetering,
        },
        meteringMode: meter.meteringMode,
      }),
    );
  }

  /** Earlier usage of the connection before a day: reading intervals (any meter) and bill periods. */
  async function usageHistory(userId: string, connectionId: string, before: DateKey): Promise<UsagePeriod[]> {
    const meters = await repos.meters.listByConnection(userId, connectionId);
    const readings = await repos.readings.listByConnection(userId, connectionId);
    const out: UsagePeriod[] = [];
    for (const interval of computeIntervals(readings, meters)) {
      const meter = meters.find((m) => m.id === interval.meterId);
      const expected = meter?.meteringMode === "time_of_use" ? 2 : 1;
      if (interval.units === null || interval.registers.length !== expected) continue;
      const from = toDateKey(Date.parse(interval.from));
      const to = toDateKey(Date.parse(interval.to));
      if (to > before || from >= to) continue;
      out.push({ from, to, units: Number(interval.units), source: "readings" });
    }
    const bills = (await repos.bills.list(userId, { connectionId }))
      .filter((b) => b.readingDate !== null)
      .sort((a, b) => a.readingDate!.localeCompare(b.readingDate!));
    for (let i = 1; i < bills.length; i++) {
      const from = bills[i - 1].readingDate!;
      const to = bills[i].readingDate!;
      if (bills[i].unitsBilled === null || to > before || from >= to) continue;
      out.push({ from, to, units: Number(bills[i].unitsBilled), source: "bill" });
    }
    return out;
  }

  async function ownMeter(userId: string, connectionId: string, meterId: string): Promise<Result<MeterRecord>> {
    const meters = await repos.meters.listByConnection(userId, connectionId);
    const meter = meters.find((m) => m.id === meterId);
    return meter ? ok(meter) : err("NOT_FOUND", "Meter not found.");
  }

  const service = {
    /**
     * The current billing cycle of a connection's active meter: start (last
     * bill's printed present reading, or a start the user enters), usage so
     * far from the user's confirmed readings, and — once the user confirms
     * the next reading date — the estimate for that usage.
     */
    async currentCycle(userId: string, connectionId: string, request: CycleRequest = {}): Promise<Result<CycleView>> {
      if (!UUID.test(connectionId)) return err("NOT_FOUND", "Connection not found.");
      const connection = await repos.connections.getById(userId, connectionId);
      if (!connection.ok) return connection;
      const c = connection.value;
      const provider = await repos.providers.getById(c.providerId);
      const meters = await repos.meters.listByConnection(userId, connectionId);
      const meter = meters.find((m) => m.removedAt === null) ?? null;
      const rawData = await repos.tariffs.loadForProvider(c.providerId);
      if (rawData.synthetic && isProduction()) return err("UNAVAILABLE", "Synthetic tariff data cannot be used in production.");
      const today = toDateKey(now());
      const base: CycleBase = {
        connection: { id: c.id, nickname: c.nickname, providerName: provider?.name ?? null, providerCode: provider?.code ?? null },
        meter: meter && { id: meter.id, serialNumber: meter.serialNumber, meteringMode: meter.meteringMode, multiplier: meter.multiplier, installedAt: meter.installedAt },
        today,
        synthetic: rawData.synthetic,
      };
      if (!meter) return ok({ ...base, state: "no_meter" });
      const registers: MeterRegisterKind[] = meter.meteringMode === "time_of_use" ? ["peak", "off_peak"] : ["total"];

      // --- Start of the cycle -----------------------------------------------------------
      const bills = (await repos.bills.list(userId, { connectionId })).filter((b) => b.readingDate !== null);
      const lastBill = bills.sort((a, b) => b.readingDate!.localeCompare(a.readingDate!) || b.billingMonth.localeCompare(a.billingMonth))[0] ?? null;
      let start: CycleStart | null = null;
      if (lastBill) {
        const values = registers.map((register) => ({ register, value: lastBill.registers.find((r) => r.register === register)?.currentReading ?? null }));
        if (values.every((v) => v.value !== null)) {
          start = {
            date: lastBill.readingDate!,
            values: values as CycleRegisterValue[],
            source: "bill",
            bill: { id: lastBill.id, billingMonth: lastBill.billingMonth },
          };
        }
      }
      // Saved with the confirmed next reading date (P3-10): used when the page has no date and no start of its own.
      const saved = await repos.nextReadings.get(userId, connectionId);
      if (!start && !request.startDate?.trim() && saved?.startValues && sameRegisters(saved.startValues, registers)) {
        start = { date: saved.cycleStart, values: saved.startValues.map((v) => ({ ...v })), source: "user", bill: null };
      }
      if (!start) {
        const entered = userStart(request, registers, today, meter);
        if (entered.state === "error" || entered.state === "missing") {
          return ok({
            ...base,
            state: "needs_start",
            reason: lastBill ? "bill_without_reading" : "no_bill",
            lastBill: lastBill && { id: lastBill.id, billingMonth: lastBill.billingMonth },
            error: entered.state === "error" ? entered.message : null,
          });
        }
        start = entered.start;
      }
      // The start reading must belong to the meter in place now (each meter is estimated separately).
      if (meter.installedAt !== null && meter.installedAt > start.date) return ok({ ...base, state: "meter_changed", start });

      // --- Usage so far ----------------------------------------------------------------
      const readings = effectiveReadings((await repos.readings.listByConnection(userId, connectionId)).filter((r) => r.meterId === meter.id));
      const after = readings.filter((r) => toDateKey(Date.parse(r.readAt)) > start.date);
      const latest = after.at(-1);
      if (!latest) return ok({ ...base, state: "needs_reading", start });
      const latestInfo = {
        readingId: latest.id,
        date: toDateKey(Date.parse(latest.readAt)),
        values: latest.values.filter((v) => registers.includes(v.register)).map((v) => ({ register: v.register, value: v.value })),
      };
      const consumed = new Map<MeterRegisterKind, string>();
      const conflicts: MeterRegisterKind[] = [];
      for (const register of registers) {
        const current = latest.values.find((v) => v.register === register);
        const startValue = start.values.find((v) => v.register === register)!;
        if (!current) {
          conflicts.push(register);
          continue;
        }
        // A rollover on any reading since the start wraps the dial once.
        const rolled = after.map((r) => r.values.find((v) => v.register === register)).find((v) => v?.rolledOver);
        const diff = registerDifference(
          { register, value: startValue.value, rolledOver: false, dialDigits: null },
          { ...current, rolledOver: Boolean(rolled), dialDigits: rolled?.dialDigits ?? null } satisfies ReadingValue,
        );
        if (diff === null) conflicts.push(register);
        else consumed.set(register, format(roundTo(mul({ v: diff, s: 2 }, mustScaled(meter.multiplier)), 2)));
      }
      if (conflicts.length) return ok({ ...base, state: "reading_conflict", start, latest: latestInfo, registers: conflicts });
      const units: EstimateInput["units"] =
        meter.meteringMode === "time_of_use"
          ? { kind: "time_of_use", peak: consumed.get("peak")!, offPeak: consumed.get("off_peak")! }
          : { kind: "total", total: consumed.get("total")! };
      const totalUnits = format([...consumed.values()].map((u) => mustScaled(u)).reduce(add));
      const usage: CycleUsage = { latest: latestInfo, units, totalUnits, days: daysBetween(start.date, latestInfo.date) };

      // --- Next reading date (confirmed by the user) -------------------------------------
      // A date in the request (a page link) overrides the saved one without saving it.
      const suggested = [addDays(start.date, 30), addDays(latestInfo.date, 1)].sort().at(-1)!;
      const savedDate = saved && saved.cycleStart === start.date ? saved.nextReadingDate : null;
      const next = request.nextReadingDate?.trim() || savedDate || undefined;
      if (!next) return ok({ ...base, state: "needs_next_date", start, usage, suggestedNextReadingDate: suggested, error: null });
      const nextError = !isDateKey(next)
        ? "Enter the next reading date as a date."
        : next < latestInfo.date
          ? "The next reading date cannot be before your latest reading."
          : daysBetween(start.date, next) > MAX_CYCLE_DAYS
            ? `The next reading date must be within ${MAX_CYCLE_DAYS} days of the cycle start.`
            : null;
      if (nextError) return ok({ ...base, state: "needs_next_date", start, usage, suggestedNextReadingDate: suggested, error: nextError });

      const billingMonth = toMonthKey(next);
      const outcome = await run(userId, connectionId, meter, { period: { start: start.date, end: latestInfo.date }, billingMonth, units, mdiKw: null });
      if (!outcome.ok) return outcome;
      return ok({ ...base, state: "estimate", start, usage, nextReadingDate: next, nextReadingDateSaved: next === savedDate, billingMonth, outcome: outcome.value });
    },

    /**
     * Saves the next reading date the user confirmed, for the connection's
     * current cycle. It is checked exactly like a date on the estimate screen
     * and saved only when the cycle can use it (state "estimate"); otherwise
     * nothing is saved and the view says why.
     */
    async saveNextReadingDate(userId: string, connectionId: string, request: CycleRequest): Promise<Result<{ view: CycleView; saved: boolean }>> {
      if (!request.nextReadingDate?.trim()) {
        return err("VALIDATION", "Enter the next reading date.", { nextReadingDate: ["Enter the next reading date."] });
      }
      const view = await service.currentCycle(userId, connectionId, request);
      if (!view.ok) return view;
      if (view.value.state !== "estimate") return ok({ view: view.value, saved: false });
      // A start the user typed (no bill) is saved with the date, so the dashboard can rebuild the cycle.
      const startValues =
        view.value.start.source === "user"
          ? view.value.start.values.flatMap((v) => (v.register === "total" || v.register === "peak" || v.register === "off_peak" ? [{ register: v.register, value: v.value }] : []))
          : null;
      const savedRow = await repos.nextReadings.save(userId, connectionId, view.value.start.date, view.value.nextReadingDate, startValues);
      if (!savedRow.ok) return savedRow;
      return ok({ view: { ...view.value, nextReadingDateSaved: true }, saved: true });
    },

    /** Removes the saved next reading date of the user's connection. */
    async clearNextReadingDate(userId: string, connectionId: string): Promise<Result<true>> {
      if (!UUID.test(connectionId)) return err("NOT_FOUND", "Connection not found.");
      const connection = await repos.connections.getById(userId, connectionId);
      if (!connection.ok) return connection;
      const cleared = await repos.nextReadings.clear(userId, connectionId);
      return cleared.ok || cleared.error.code === "NOT_FOUND" ? ok(true) : cleared;
    },

    /**
     * Forecast for the current cycle: units first (low, likely, high), then
     * "Estimated charges before taxes" for each figure from the estimate
     * engine. Without an approved tariff, the units forecast is still shown.
     */
    async forecastCycle(userId: string, connectionId: string, request: CycleRequest = {}): Promise<Result<ForecastView>> {
      const cycleResult = await service.currentCycle(userId, connectionId, request);
      if (!cycleResult.ok) return cycleResult;
      const cycle = cycleResult.value;
      if (cycle.state === "needs_reading") {
        const history = await usageHistory(userId, connectionId, cycle.start.date);
        const forecast = forecastUnits({ cycleStart: cycle.start.date, nextReadingDate: addDays(cycle.start.date, 30), today: cycle.today, latest: null, history });
        return ok({ cycle, forecast, charges: null, warnings: [] });
      }
      if (cycle.state !== "estimate") return ok({ cycle, forecast: null, charges: null, warnings: [] });

      const history = await usageHistory(userId, connectionId, cycle.start.date);
      const forecast = forecastUnits({
        cycleStart: cycle.start.date,
        nextReadingDate: cycle.nextReadingDate,
        today: cycle.today,
        latest: { date: cycle.usage.latest.date, units: Number(cycle.usage.totalUnits) },
        history,
      });
      if (forecast.status !== "forecast") return ok({ cycle, forecast, charges: null, warnings: [] });

      const connection = await repos.connections.getById(userId, connectionId);
      if (!connection.ok) return connection;
      const meters = await repos.meters.listByConnection(userId, connectionId);
      const meter = meters.find((m) => m.id === cycle.meter?.id);
      if (!meter) return err("NOT_FOUND", "Meter not found.");

      // Time of use: the forecast total is split by the peak share measured so far.
      const used = cycle.usage.units;
      const peakShare = used.kind === "time_of_use" && Number(cycle.usage.totalUnits) > 0 ? Number(used.peak) / Number(cycle.usage.totalUnits) : 0.5;
      const unitsFor = (total: number): EstimateInput["units"] => {
        if (used.kind === "total") return { kind: "total", total: String(total) };
        const peak = Math.round(total * peakShare);
        return { kind: "time_of_use", peak: String(peak), offPeak: String(total - peak) };
      };
      const charges: ScenarioCharges[] = [];
      for (const scenario of ["low", "likely", "high"] as const) {
        const units = unitsFor(forecast[scenario]);
        const outcome = await run(userId, connectionId, meter, {
          period: { start: cycle.start.date, end: cycle.nextReadingDate },
          billingMonth: cycle.billingMonth,
          units,
          mdiKw: null,
        });
        if (!outcome.ok) return outcome;
        charges.push({ scenario, units, totalUnits: forecast[scenario], outcome: outcome.value });
      }

      const c = connection.value;
      const data = await tariffData(c.providerId);
      const rateClass = meter.meteringMode === "time_of_use" ? null : c.residentialStatus;
      const slabs =
        data.ok && rateClass
          ? slabLimits(data.value, { providerId: c.providerId, categoryId: c.tariffCategoryId, rateClass, day: addDays(cycle.nextReadingDate, -1) })
          : null;
      const warnings = forecastWarnings(forecast, rateClass, slabs);
      return ok({ cycle, forecast, charges, warnings });
    },

    /** Read-only tariff reference for the given providers (approved rows only). */
    async tariffOverview(userId: string, providerIds: string[]): Promise<Result<TariffOverview>> {
      if (!userId) return err("UNAUTHENTICATED", "Sign in to see tariffs.");
      const providers: TariffOverview["providers"] = [];
      let synthetic = false;
      let taxRules: TariffOverview["taxRules"] = [];
      for (const providerId of [...new Set(providerIds)]) {
        const provider = await repos.providers.getById(providerId);
        if (!provider) continue;
        const data = await tariffData(providerId);
        if (!data.ok) return data;
        const d = data.value;
        synthetic ||= d.synthetic;
        const source = (id: string | null) => (id ? (d.sources.find((s) => s.id === id) ?? null) : null);
        providers.push({
          provider,
          versions: d.versions
            .filter((v) => v.providerId === providerId)
            .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
            .map((v) => ({ ...v, source: source(v.sourceId) })),
          adjustments: d.adjustments.filter((a) => a.providerIds.includes(providerId)).map((a) => ({ ...a, source: source(a.sourceId) })),
        });
        taxRules = d.taxRules.map((t) => ({ ...t, source: source(t.sourceId) }));
      }
      return ok({ synthetic, providers, taxRules });
    },

    /** "Estimated charges before taxes" for one meter and one reading period. */
    async estimate(userId: string, raw: unknown): Promise<Result<EstimateOutcome>> {
      const parsed = validateDeep(estimateRequestSchema, raw);
      if (!parsed.ok) return parsed;
      const r = parsed.value;
      if (!UUID.test(r.connectionId) || !UUID.test(r.meterId)) return err("NOT_FOUND", "Connection not found.");
      const connection = await repos.connections.getById(userId, r.connectionId);
      if (!connection.ok) return connection;
      const meter = await ownMeter(userId, r.connectionId, r.meterId);
      if (!meter.ok) return meter;
      return run(userId, r.connectionId, meter.value, { period: r.period, billingMonth: r.billingMonth, units: r.units, mdiKw: r.mdiKw });
    },

    /**
     * Compares a saved bill with the estimate for the same period, on energy
     * and fixed charges only (earlier adjustments are not transcribed and
     * taxes are incomplete). The period runs from the previous bill's printed
     * reading date to this bill's.
     */
    async backtestBill(userId: string, billId: string): Promise<Result<BacktestView>> {
      if (!UUID.test(billId)) return err("NOT_FOUND", "Bill not found.");
      const bill = await repos.bills.getById(userId, billId);
      if (!bill.ok) return bill;
      const b = bill.value;
      const previous = (await repos.bills.list(userId, { connectionId: b.connectionId }))
        .filter((x) => x.billingMonth < b.billingMonth && x.readingDate !== null)
        .sort((x, y) => y.billingMonth.localeCompare(x.billingMonth))[0];
      if (!b.readingDate || !previous?.readingDate) {
        return ok({
          outcome: unavailable("period_unknown", "The reading dates of this bill and the previous one are needed to compare."),
          comparisons: [],
        });
      }
      const meters = await repos.meters.listByConnection(userId, b.connectionId);
      const meter = meters.find((m) => meterCovers(m, previous.readingDate!, b.readingDate!));
      if (!meter) {
        return ok({
          outcome: unavailable("meter_changed", "The meter was replaced during this period. Each meter is estimated separately, using its own readings."),
          comparisons: [],
        });
      }
      const units = unitsFromBill(b, meter);
      if (!units) {
        return ok({ outcome: unavailable("invalid_input", "This bill has no units or register readings to compare with."), comparisons: [] });
      }
      const outcome = await run(userId, b.connectionId, meter, {
        period: { start: previous.readingDate, end: b.readingDate },
        billingMonth: b.billingMonth,
        units,
        mdiKw: b.mdiKw,
      });
      if (!outcome.ok) return outcome;
      const billedItems = b.lineItems.filter((li) => li.type === "energy" || li.type === "fixed_charges");
      const billedPaisa = billedItems.length ? billedItems.reduce((s, li) => s + li.amountPaisa, 0) : null;
      const comparisons =
        outcome.value.status === "estimated"
          ? outcome.value.estimates.flatMap((e) => {
              const estimatedPaisa = e.lines.filter((l) => l.kind === "energy" || l.kind === "fixed" || l.kind === "minimum").reduce((s, l) => s + l.amountPaisa, 0);
              // A card standing for several versions with the same result compares once per version.
              return [e, ...e.sameAs].map((v) => ({
                versionCode: v.version.code,
                estimatedPaisa,
                billedPaisa,
                differencePaisa: billedPaisa === null ? null : billedPaisa - estimatedPaisa,
                atLeast: e.atLeast,
              }));
            })
          : [];
      return ok({ outcome: outcome.value, comparisons });
    },
  };
  return service;
}

export type EstimateService = ReturnType<typeof createEstimateService>;

/** Units from the bill: ToU registers for a ToU meter; otherwise units billed, or the total register. */
export function unitsFromBill(bill: BillRecord, meter: MeterRecord): EstimateInput["units"] | null {
  const multiplier = mustScaled(meter.multiplier);
  const consumed = (register: "total" | "peak" | "off_peak"): Scaled | null => {
    const r = bill.registers.find((x) => x.register === register);
    if (!r?.previousReading || !r.currentReading) return null;
    const diff = sub(mustScaled(r.currentReading), mustScaled(r.previousReading));
    return diff.v < 0n ? null : mul(diff, multiplier);
  };
  // Register difference x multiplier, rounded to 2 decimals (the units scale).
  const toUnits = (u: Scaled) => format(roundTo(u, 2));
  if (meter.meteringMode === "time_of_use") {
    const peak = consumed("peak");
    const offPeak = consumed("off_peak");
    return peak && offPeak ? { kind: "time_of_use", peak: toUnits(peak), offPeak: toUnits(offPeak) } : null;
  }
  if (bill.unitsBilled) return { kind: "total", total: bill.unitsBilled };
  const total = consumed("total");
  return total ? { kind: "total", total: toUnits(total) } : null;
}

/** The saved start has exactly the registers this meter reads (total, or peak and off-peak). */
function sameRegisters(values: { register: string }[], registers: MeterRegisterKind[]): boolean {
  return values.map((v) => v.register).sort().join(",") === [...registers].sort().join(",");
}

type UserStart = { state: "missing" } | { state: "error"; message: string } | { state: "ok"; start: CycleStart };

/** A cycle start entered on the estimate screen (used only when no bill gives one). */
function userStart(request: CycleRequest, registers: MeterRegisterKind[], today: DateKey, meter: MeterRecord): UserStart {
  const date = request.startDate?.trim() ?? "";
  const raw: Partial<Record<MeterRegisterKind, string>> = { total: request.startTotal, peak: request.startPeak, off_peak: request.startOffPeak };
  const values = registers.map((register) => ({ register, value: raw[register]?.trim().replace(/,/g, "") ?? "" }));
  if (!date && values.every((v) => !v.value)) return { state: "missing" };
  if (!isDateKey(date)) return { state: "error", message: "Enter the date of the start reading." };
  if (date > today) return { state: "error", message: "The start date cannot be in the future." };
  if (meter.installedAt !== null && date < meter.installedAt) return { state: "error", message: "The start date is before this meter was installed." };
  if (values.some((v) => !READING_VALUE.test(v.value))) return { state: "error", message: "Enter the start reading as a number, up to 2 decimals." };
  return {
    state: "ok",
    start: { date, values: values.map((v) => ({ register: v.register, value: format(mustScaled(v.value), 2) })), source: "user", bill: null },
  };
}
