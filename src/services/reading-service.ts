import type { Repositories } from "@/data/repositories";
import { registersForMeteringMode, type MeterRecord, type MeterRegisterKind } from "@/domain/connections/types";
import type { MeterReadingRecord, MeterSettingCorrectionRecord, ReadingValue } from "@/domain/readings/types";
import { computeIntervals, currentReadings, type UsageInterval } from "@/domain/readings/usage";
import { checkReading, type ReadingError } from "@/domain/readings/validation";
import { toDateKey, type DateKey } from "@/domain/shared/time";
import { validateDeep } from "@/lib/validation";
import {
  correctionInputSchema,
  meterSettingCorrectionSchema,
  readingInputSchema,
  replacementInputSchema,
  type ReadingInput,
} from "@/lib/validation/reading-schemas";
import { err, ok, type FieldErrors, type Result } from "@/types/result";

export const REGISTER_LABELS: Record<MeterRegisterKind, string> = {
  total: "Total",
  peak: "Peak",
  off_peak: "Off-peak",
  import: "Import",
  export: "Export",
};

export interface MeterSummary {
  id: string;
  label: string;
  serialNumber: string | null;
  meteringMode: MeterRecord["meteringMode"];
  registers: readonly MeterRegisterKind[];
  multiplier: string;
  installedAt: string | null;
  removedAt: string | null;
  active: boolean;
  readingCount: number;
}

export interface ReadingHistoryItem {
  id: string;
  meterId: string;
  meterLabel: string;
  readAt: string;
  kind: MeterReadingRecord["kind"];
  source: MeterReadingRecord["source"];
  status: MeterReadingRecord["status"];
  values: ReadingValue[];
  notes: string | null;
  correctionReason: string | null;
  supersedesId: string | null;
  /** The newer reading that replaced this one, if any. */
  supersededById: string | null;
  /** Confirmed and not superseded: used in calculations. */
  effective: boolean;
  /** Units since the previous effective reading of the same meter (6 dp), when known. */
  unitsSincePrevious: string | null;
  dailyAverage: string | null;
  unusual: boolean;
  photoDocumentId: string | null;
  createdAt: string;
}

export type ReadingSubmitOutcome =
  | { status: "saved"; readingId: string; unitsSincePrevious: string | null; unusual: boolean; confirmed: boolean }
  | {
      /** A value is lower than the previous confirmed reading: the user must choose what happened. */
      status: "needs_resolution";
      lowerThanPrevious: MeterRegisterKind[];
      previous: { readAt: string; values: ReadingValue[] };
      meterId: string;
    };

export interface ReadingServiceDependencies {
  repos: Pick<Repositories, "connections" | "meters" | "readings" | "documents">;
  now?: () => Date;
  newId?: () => string;
}

const CONNECTION_NOT_FOUND = "Connection not found.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function meterLabel(meter: Pick<MeterRecord, "serialNumber" | "removedAt" | "installedAt">): string {
  const name = meter.serialNumber ? `Meter ${meter.serialNumber}` : "Meter";
  if (meter.removedAt) return `${name} (removed ${meter.removedAt})`;
  return meter.installedAt ? `${name} (since ${meter.installedAt})` : `${name} (current)`;
}

/** Turns domain check errors into form field errors. */
function checkErrors(errors: ReadingError[], prefix = "values"): Result<never> {
  const fieldErrors: FieldErrors = {};
  for (const e of errors) {
    const key = e.register ? `${prefix}.${e.register}.value` : e.code === "registers_mismatch" ? "values" : "readAt";
    (fieldErrors[key] ??= []).push(e.message);
  }
  return err("VALIDATION", errors[0]?.message ?? "Please check the reading.", fieldErrors);
}

function toValues(input: ReadingInput["values"], registers: readonly MeterRegisterKind[]): Result<ReadingValue[]> {
  const missing: FieldErrors = {};
  const values: ReadingValue[] = [];
  for (const register of registers) {
    const v = input[register];
    if (!v) {
      missing[`values.${register}.value`] = [`Enter the ${REGISTER_LABELS[register].toLowerCase()} reading.`];
      continue;
    }
    values.push({ register, value: v.value, rolledOver: v.rolledOver, dialDigits: v.dialDigits });
  }
  if (Object.keys(missing).length) return err("VALIDATION", "Please enter a value for every register of this meter.", missing);
  return ok(values);
}

/** The meter in place on a given (Karachi) day; the active one is preferred on a replacement day. */
function meterForDay(meters: MeterRecord[], day: DateKey): MeterRecord | undefined {
  const covering = meters.filter((m) => (!m.installedAt || m.installedAt <= day) && (!m.removedAt || day <= m.removedAt));
  return covering.find((m) => m.removedAt === null) ?? covering.at(-1);
}

export function createReadingService(deps: ReadingServiceDependencies) {
  const { repos } = deps;
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => crypto.randomUUID());

  async function load(userId: string, connectionId: string) {
    if (!UUID.test(connectionId)) return err<never>("NOT_FOUND", CONNECTION_NOT_FOUND);
    const connection = await repos.connections.getById(userId, connectionId);
    if (!connection.ok) return connection;
    const [meters, readings] = await Promise.all([
      repos.meters.listByConnection(userId, connectionId),
      repos.readings.listByConnection(userId, connectionId),
    ]);
    return ok({ connection: connection.value, meters, readings });
  }

  async function saveChecked(
    userId: string,
    input: ReadingInput,
    context: { meters: MeterRecord[]; readings: MeterReadingRecord[] },
    meter: MeterRecord,
    correction: { supersedes: MeterReadingRecord; reason: string } | null,
  ): Promise<Result<ReadingSubmitOutcome>> {
    const values = toValues(input.values, registersForMeteringMode(meter.meteringMode));
    if (!values.ok) return values;
    const intervals = computeIntervals(context.readings, context.meters);
    const check = checkReading({
      meter,
      meterReadings: context.readings.filter((r) => r.meterId === meter.id),
      candidate: { readAt: input.readAt, values: values.value, supersedesId: correction?.supersedes.id ?? null },
      now: now().getTime(),
      recentIntervals: intervals,
    });
    if (check.errors.length) return checkErrors(check.errors);
    if (check.lowerThanPrevious.length && !input.saveAsUnconfirmed) {
      return ok({
        status: "needs_resolution",
        lowerThanPrevious: check.lowerThanPrevious,
        previous: { readAt: check.previous!.readAt, values: check.previous!.values },
        meterId: meter.id,
      });
    }
    const confirmed = !input.saveAsUnconfirmed;
    const saved = await repos.readings.create(
      userId,
      {
        id: newId(),
        connectionId: meter.connectionId,
        meterId: meter.id,
        readAt: input.readAt,
        kind: correction ? correction.supersedes.kind : "regular",
        source: correction ? "correction" : "manual_entry",
        status: confirmed ? "confirmed" : "unconfirmed",
        supersedesId: correction?.supersedes.id ?? null,
        correctionReason: correction?.reason ?? null,
        notes: input.notes,
        values: values.value,
      },
      input.photoDocumentId,
    );
    if (!saved.ok) return saved;
    return ok({
      status: "saved",
      readingId: saved.value.id,
      unitsSincePrevious: confirmed ? check.unitsSincePrevious : null,
      unusual: confirmed && check.unusual,
      confirmed,
    });
  }

  return {
    async getConnectionContext(userId: string, connectionId: string) {
      const loaded = await load(userId, connectionId);
      if (!loaded.ok) return loaded;
      const { connection, meters, readings } = loaded.value;
      const summaries: MeterSummary[] = meters.map((m) => ({
        id: m.id,
        label: meterLabel(m),
        serialNumber: m.serialNumber,
        meteringMode: m.meteringMode,
        registers: registersForMeteringMode(m.meteringMode),
        multiplier: m.multiplier,
        installedAt: m.installedAt,
        removedAt: m.removedAt,
        active: m.removedAt === null,
        readingCount: readings.filter((r) => r.meterId === m.id).length,
      }));
      return ok({ connection: { id: connection.id, nickname: connection.nickname, status: connection.status }, meters: summaries });
    },

    async history(userId: string, connectionId: string): Promise<Result<ReadingHistoryItem[]>> {
      const loaded = await load(userId, connectionId);
      if (!loaded.ok) return loaded;
      const { meters, readings } = loaded.value;
      const [intervals, photos] = await Promise.all([
        Promise.resolve(computeIntervals(readings, meters)),
        repos.documents.list(userId, { connectionId }),
      ]);
      const intervalByReading = new Map<string, UsageInterval>(intervals.map((i) => [i.toReadingId, i]));
      const supersededBy = new Map(readings.filter((r) => r.supersedesId).map((r) => [r.supersedesId!, r.id]));
      const current = new Set(currentReadings(readings).map((r) => r.id));
      const meterById = new Map(meters.map((m) => [m.id, m]));
      return ok(
        readings
          .map((r): ReadingHistoryItem => {
            const interval = intervalByReading.get(r.id);
            return {
              id: r.id,
              meterId: r.meterId,
              meterLabel: meterById.get(r.meterId) ? meterLabel(meterById.get(r.meterId)!) : "Meter",
              readAt: r.readAt,
              kind: r.kind,
              source: r.source,
              status: r.status,
              values: r.values,
              notes: r.notes,
              correctionReason: r.correctionReason,
              supersedesId: r.supersedesId,
              supersededById: supersededBy.get(r.id) ?? null,
              effective: r.status === "confirmed" && current.has(r.id),
              unitsSincePrevious: interval?.units ?? null,
              dailyAverage: interval?.dailyAverage ?? null,
              unusual: interval?.unusual ?? false,
              photoDocumentId: photos.find((d) => d.readingId === r.id)?.id ?? null,
              createdAt: r.createdAt,
            };
          })
          .sort((a, b) => b.readAt.localeCompare(a.readAt) || b.createdAt.localeCompare(a.createdAt)),
      );
    },

    async submit(userId: string, raw: unknown): Promise<Result<ReadingSubmitOutcome>> {
      const parsed = validateDeep(readingInputSchema, raw);
      if (!parsed.ok) return parsed;
      const input = parsed.value;
      const loaded = await load(userId, input.connectionId);
      if (!loaded.ok) return loaded;
      const { meters } = loaded.value;
      const meter = input.meterId
        ? meters.find((m) => m.id === input.meterId)
        : meterForDay(meters, toDateKey(Date.parse(input.readAt)));
      if (!meter) {
        return err("VALIDATION", "No meter of this connection was in place on that date.", { readAt: ["No meter was in place on this date."] });
      }
      return saveChecked(userId, input, loaded.value, meter, null);
    },

    /** Adds a corrected version of a reading; the original stays in history. Also used to confirm an unconfirmed reading. */
    async correct(userId: string, raw: unknown): Promise<Result<ReadingSubmitOutcome>> {
      const parsed = validateDeep(correctionInputSchema, raw);
      if (!parsed.ok) return parsed;
      const input = parsed.value;
      const loaded = await load(userId, input.connectionId);
      if (!loaded.ok) return loaded;
      const target = loaded.value.readings.find((r) => r.id === input.supersedesId);
      if (!target) return err("NOT_FOUND", "Reading not found.");
      if (loaded.value.readings.some((r) => r.supersedesId === target.id)) {
        return err("CONFLICT", "This reading has already been corrected. Correct the latest version instead.");
      }
      const meter = loaded.value.meters.find((m) => m.id === target.meterId)!;
      return saveChecked(userId, input, loaded.value, meter, { supersedes: target, reason: input.correctionReason });
    },

    /** Closes the active meter with a final reading and starts the new meter with an opening reading, atomically. */
    async replaceMeter(userId: string, raw: unknown): Promise<Result<{ meterId: string }>> {
      const parsed = validateDeep(replacementInputSchema, raw);
      if (!parsed.ok) return parsed;
      const input = parsed.value;
      const loaded = await load(userId, input.connectionId);
      if (!loaded.ok) return loaded;
      const old = loaded.value.meters.find((m) => m.id === input.oldMeterId && m.removedAt === null);
      if (!old) return err("CONFLICT", "This meter has already been replaced. Reload the page.");

      const closingDay = toDateKey(Date.parse(input.closingReadAt));
      const openingDay = toDateKey(Date.parse(input.openingReadAt));
      const dateErrors: FieldErrors = {};
      if (closingDay > input.replacedOn) dateErrors.closingReadAt = ["The final reading must be on or before the replacement date."];
      if (openingDay < input.replacedOn) dateErrors.openingReadAt = ["The first reading of the new meter must be on or after the replacement date."];
      if (Date.parse(input.openingReadAt) <= Date.parse(input.closingReadAt)) {
        (dateErrors.openingReadAt ??= []).push("The new meter's first reading must be after the old meter's final reading.");
      }
      if (old.installedAt && input.replacedOn < old.installedAt) dateErrors.replacedOn = ["This is before the old meter was installed."];
      if (Object.keys(dateErrors).length) return err("VALIDATION", "Please check the dates.", dateErrors);

      const closingValues = toValues(input.closingValues, registersForMeteringMode(old.meteringMode));
      if (!closingValues.ok) return closingValues;
      const check = checkReading({
        meter: old,
        meterReadings: loaded.value.readings.filter((r) => r.meterId === old.id),
        candidate: { readAt: input.closingReadAt, values: closingValues.value },
        now: now().getTime(),
      });
      if (check.errors.length) return checkErrors(check.errors, "closingValues");
      if (check.lowerThanPrevious.length) {
        return err("VALIDATION", "The final reading is lower than the old meter's previous reading.", Object.fromEntries(
          check.lowerThanPrevious.map((r) => [`closingValues.${r}.value`, ["Lower than the previous reading of the old meter. Check the value, or mark a rollover."]]),
        ));
      }
      if (check.next) {
        return err("VALIDATION", "The old meter has readings after this final reading. Choose a later date.", {
          closingReadAt: ["The old meter has later readings."],
        });
      }
      const openingRegisters = registersForMeteringMode(input.meteringMode);
      const openingValues = toValues(
        Object.fromEntries(Object.entries(input.openingValues).map(([k, v]) => [k, { ...v!, rolledOver: false, dialDigits: null }])),
        openingRegisters,
      );
      if (!openingValues.ok) {
        return err("VALIDATION", openingValues.error.message, Object.fromEntries(
          Object.entries(openingValues.error.fieldErrors ?? {}).map(([k, v]) => [k.replace(/^values\./, "openingValues."), v]),
        ));
      }

      const result = await repos.readings.replaceMeter(userId, {
        connectionId: input.connectionId,
        oldMeterId: old.id,
        closingReadingId: newId(),
        closingReadAt: input.closingReadAt,
        closingValues: closingValues.value,
        replacedOn: input.replacedOn,
        newMeterId: newId(),
        newMeter: { serialNumber: input.serialNumber, meteringMode: input.meteringMode, multiplier: input.multiplier },
        openingReadingId: newId(),
        openingReadAt: input.openingReadAt,
        openingValues: openingValues.value,
        notes: input.notes,
      });
      return result.ok ? ok({ meterId: result.value.meter.id }) : result;
    },

    /** Corrects a locked metering mode or multiplier that was entered wrongly; recorded with old and new value. */
    async correctMeterSetting(userId: string, raw: unknown): Promise<Result<MeterSettingCorrectionRecord>> {
      const parsed = validateDeep(meterSettingCorrectionSchema, raw);
      if (!parsed.ok) return parsed;
      const input = parsed.value;
      const loaded = await load(userId, input.connectionId);
      if (!loaded.ok) return loaded;
      if (!loaded.value.meters.some((m) => m.id === input.meterId)) return err("NOT_FOUND", "Meter not found.");
      return repos.readings.correctMeterSetting(userId, {
        connectionId: input.connectionId,
        meterId: input.meterId,
        setting: input.setting,
        newValue: input.newValue,
        reason: input.reason,
      });
    },

    async settingCorrections(userId: string, connectionId: string): Promise<MeterSettingCorrectionRecord[]> {
      if (!UUID.test(connectionId)) return [];
      return repos.readings.listSettingCorrections(userId, connectionId);
    },
  };
}

export type ReadingService = ReturnType<typeof createReadingService>;
