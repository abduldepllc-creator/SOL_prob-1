import type { ReadingRepository } from "@/data/repositories";
import { findOverlappingMeter, METER_PERIOD_OVERLAP } from "@/domain/connections/meter-periods";
import { registersForMeteringMode, type MeterRecord } from "@/domain/connections/types";
import type { MeterReadingRecord, NewMeterReadingRecord } from "@/domain/readings/types";
import { DIAL_DIGITS_MAX, DIAL_DIGITS_MIN } from "@/domain/readings/types";
import { compareDecimal } from "@/domain/shared/decimal";
import { toDateKey } from "@/domain/shared/time";
import { err, ok, type Result } from "@/types/result";

import type { MockContext } from "./mock-context";
import type { MockDatabaseState } from "./mock-database";

const READING_NOT_FOUND = "Reading not found.";
const FUTURE_TOLERANCE_MS = 5 * 60_000;

/**
 * Inserts a reading into the draft after the same structural checks as the
 * database (migration 0007). Business rules (previous/next comparisons,
 * lower values, unusual changes) live in the service.
 */
function insertReading(
  s: MockDatabaseState,
  userId: string,
  reading: NewMeterReadingRecord,
  timestamp: string,
  photoDocumentId?: string | null,
): Result<MeterReadingRecord> {
  const connection = s.connections.find((c) => c.id === reading.connectionId && c.userId === userId);
  if (!connection) return err("NOT_FOUND", "Connection not found.");
  const meter = s.meters.find((m) => m.id === reading.meterId && m.connectionId === connection.id);
  if (!meter) return err("NOT_FOUND", "Meter not found for this connection.");
  if (s.readings.some((r) => r.id === reading.id)) return err("CONFLICT", "Reading id already exists.");

  const at = Date.parse(reading.readAt);
  if (!Number.isFinite(at)) return err("VALIDATION", "Invalid reading time.");
  if (at > Date.parse(timestamp) + FUTURE_TOLERANCE_MS) {
    return err("VALIDATION", "The reading date and time cannot be in the future.", { readAt: ["Choose a time that is not in the future."] });
  }
  const day = toDateKey(at);
  if (meter.installedAt && day < meter.installedAt) return err("VALIDATION", "The reading is before this meter was installed.");
  if (meter.removedAt && day > meter.removedAt) return err("VALIDATION", "The reading is after this meter was removed.");

  const expected = registersForMeteringMode(meter.meteringMode);
  const given = reading.values.map((v) => v.register);
  if (given.length !== expected.length || expected.some((r) => !given.includes(r))) {
    return err("VALIDATION", "The values do not match this meter's registers.");
  }
  for (const v of reading.values) {
    if (compareDecimal(v.value, "0", 2) < 0) return err("VALIDATION", "Readings cannot be negative.");
    const digitsOk = v.rolledOver
      ? v.dialDigits !== null && Number.isInteger(v.dialDigits) && v.dialDigits >= DIAL_DIGITS_MIN && v.dialDigits <= DIAL_DIGITS_MAX
      : v.dialDigits === null;
    if (!digitsOk) return err("VALIDATION", "Invalid rollover details.");
  }

  if (reading.supersedesId) {
    const target = s.readings.find((r) => r.id === reading.supersedesId && r.meterId === meter.id);
    if (!target) return err("NOT_FOUND", READING_NOT_FOUND);
    if (s.readings.some((r) => r.supersedesId === target.id)) {
      return err("CONFLICT", "This reading has already been corrected. Correct the latest version instead.");
    }
    if (reading.source !== "correction" || !reading.correctionReason?.trim()) {
      return err("VALIDATION", "A correction needs a reason.");
    }
  }

  const superseded = new Set(s.readings.map((r) => r.supersedesId).filter(Boolean));
  const duplicate = s.readings.some(
    (r) => r.meterId === meter.id && Date.parse(r.readAt) === at && r.id !== reading.supersedesId && !superseded.has(r.id),
  );
  if (duplicate) {
    return err("CONFLICT", "This meter already has a reading at exactly this date and time.", {
      readAt: ["This meter already has a reading at this date and time."],
    });
  }

  if (photoDocumentId) {
    const document = s.documents.find((d) => d.id === photoDocumentId && d.userId === userId);
    if (!document || document.connectionId !== connection.id || document.kind !== "meter_photo") {
      return err("VALIDATION", "The photo could not be attached. Please upload it again.");
    }
    if (document.billId || document.readingId) return err("CONFLICT", "This photo is already attached to another record.");
    document.readingId = reading.id;
  }

  const record: MeterReadingRecord = {
    ...reading,
    readAt: new Date(at).toISOString(),
    userId,
    values: reading.values.map((v) => ({ ...v })),
    createdAt: timestamp,
  };
  s.readings.push(record);
  return ok(record);
}

const byTime = (a: MeterReadingRecord, b: MeterReadingRecord) =>
  a.readAt.localeCompare(b.readAt) || a.createdAt.localeCompare(b.createdAt);

export function createMockReadingRepository(ctx: MockContext): ReadingRepository {
  const { db, write, now, newId } = ctx;

  return {
    async listByConnection(userId, connectionId) {
      return db.read((s) => s.readings.filter((r) => r.userId === userId && r.connectionId === connectionId).sort(byTime));
    },
    async listByUser(userId) {
      return db.read((s) => s.readings.filter((r) => r.userId === userId).sort(byTime));
    },
    async getById(userId, id) {
      const reading = await db.read((s) => s.readings.find((r) => r.id === id && r.userId === userId));
      return reading ? ok(reading) : err("NOT_FOUND", READING_NOT_FOUND);
    },
    async create(userId, reading, photoDocumentId) {
      return write((s) => insertReading(s, userId, reading, now(), photoDocumentId));
    },
    async replaceMeter(userId, input) {
      return write((s) => {
        const timestamp = now();
        const old = s.meters.find(
          (m) => m.id === input.oldMeterId && m.connectionId === input.connectionId && m.userId === userId && m.removedAt === null,
        );
        if (!old) return err("CONFLICT", "The meter to replace is not the active meter of this connection.");
        if (old.installedAt && input.replacedOn < old.installedAt) {
          return err("VALIDATION", "The replacement date is before the old meter was installed.");
        }

        const closing = insertReading(
          s,
          userId,
          {
            id: input.closingReadingId,
            connectionId: input.connectionId,
            meterId: old.id,
            readAt: input.closingReadAt,
            kind: "closing",
            source: "meter_replacement",
            status: "confirmed",
            supersedesId: null,
            correctionReason: null,
            notes: input.notes,
            values: input.closingValues,
          },
          timestamp,
        );
        if (!closing.ok) return closing;

        old.removedAt = input.replacedOn;
        old.updatedAt = timestamp;
        if (s.meters.some((m) => m.id === input.newMeterId)) return err("CONFLICT", "Meter id already exists.");
        const meter: MeterRecord = {
          id: input.newMeterId,
          connectionId: input.connectionId,
          userId,
          serialNumber: input.newMeter.serialNumber,
          meteringMode: input.newMeter.meteringMode,
          multiplier: input.newMeter.multiplier,
          installedAt: input.replacedOn,
          removedAt: null,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        // Mirrors meters_no_overlapping_periods (migration 0013).
        if (findOverlappingMeter(s.meters, meter)) return err("CONFLICT", METER_PERIOD_OVERLAP);
        s.meters.push(meter);

        const opening = insertReading(
          s,
          userId,
          {
            id: input.openingReadingId,
            connectionId: input.connectionId,
            meterId: meter.id,
            readAt: input.openingReadAt,
            kind: "opening",
            source: "meter_replacement",
            status: "confirmed",
            supersedesId: null,
            correctionReason: null,
            notes: null,
            values: input.openingValues,
          },
          timestamp,
        );
        if (!opening.ok) return opening; // rolls back the closing reading and the meter change too
        return ok({ meter, closing: closing.value, opening: opening.value });
      });
    },
    async correctMeterSetting(userId, correction) {
      return write((s) => {
        const meter = s.meters.find(
          (m) => m.id === correction.meterId && m.connectionId === correction.connectionId && m.userId === userId,
        );
        if (!meter) return err("NOT_FOUND", "Meter not found for this connection.");
        const reason = correction.reason.trim();
        if (reason.length < 3 || reason.length > 300) return err("VALIDATION", "Please give a reason (3–300 characters).");
        const oldValue = correction.setting === "metering_mode" ? meter.meteringMode : meter.multiplier;
        if (correction.setting === "metering_mode") {
          if (correction.newValue !== "standard" && correction.newValue !== "time_of_use") return err("VALIDATION", "Invalid metering mode.");
          if (correction.newValue === meter.meteringMode) return err("VALIDATION", "The corrected value is the same as the current value.");
          meter.meteringMode = correction.newValue;
        } else {
          if (!/^\d{1,6}\.\d{4}$/.test(correction.newValue) || compareDecimal(correction.newValue, "0", 4) <= 0) {
            return err("VALIDATION", "Invalid multiplier.");
          }
          if (compareDecimal(correction.newValue, meter.multiplier, 4) === 0) {
            return err("VALIDATION", "The corrected value is the same as the current value.");
          }
          meter.multiplier = correction.newValue;
        }
        const timestamp = now();
        meter.updatedAt = timestamp;
        const record = { id: newId(), userId, ...correction, reason, oldValue, createdAt: timestamp };
        s.meterSettingCorrections.push(record);
        return ok(record);
      });
    },
    async listSettingCorrections(userId, connectionId) {
      return db.read((s) =>
        s.meterSettingCorrections
          .filter((c) => c.userId === userId && c.connectionId === connectionId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      );
    },
  };
}
