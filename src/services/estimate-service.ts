import type { Repositories } from "@/data/repositories";
import type { BillRecord } from "@/domain/bills/types";
import type { MeterRecord } from "@/domain/connections/types";
import { format, mul, mustScaled, roundTo, sub, type Scaled } from "@/domain/tariffs/arithmetic";
import { estimateBill, type EstimateInput, type EstimateOutcome } from "@/domain/tariffs/estimate";
import { approvedOnly } from "@/domain/tariffs/types";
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
 * Not built yet, by design: the forecast and the budget.
 */
export interface EstimateServiceDependencies {
  repos: Pick<Repositories, "connections" | "meters" | "tariffCategories" | "tariffs" | "bills">;
}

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
function meterCovers(meter: MeterRecord, start: string, end: string): boolean {
  return (meter.installedAt === null || meter.installedAt <= start) && (meter.removedAt === null || end <= meter.removedAt);
}

export function createEstimateService({ repos }: EstimateServiceDependencies) {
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
    const data = approvedOnly(await repos.tariffs.loadForProvider(connection.value.providerId));
    const c = connection.value;
    return ok(
      estimateBill(data, {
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

  async function ownMeter(userId: string, connectionId: string, meterId: string): Promise<Result<MeterRecord>> {
    const meters = await repos.meters.listByConnection(userId, connectionId);
    const meter = meters.find((m) => m.id === meterId);
    return meter ? ok(meter) : err("NOT_FOUND", "Meter not found.");
  }

  return {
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
          ? outcome.value.estimates.map((e) => {
              const estimatedPaisa = e.lines.filter((l) => l.kind === "energy" || l.kind === "fixed" || l.kind === "minimum").reduce((s, l) => s + l.amountPaisa, 0);
              return {
                versionCode: e.version.code,
                estimatedPaisa,
                billedPaisa,
                differencePaisa: billedPaisa === null ? null : billedPaisa - estimatedPaisa,
                atLeast: e.atLeast,
              };
            })
          : [];
      return ok({ outcome: outcome.value, comparisons });
    },
  };
}

/** Units from the bill: ToU registers for a ToU meter; otherwise units billed, or the total register. */
function unitsFromBill(bill: BillRecord, meter: MeterRecord): EstimateInput["units"] | null {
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
