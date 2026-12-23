import type { MeterRecord } from "./types";

/**
 * Meter periods, mirroring `meters_no_overlapping_periods` (migration 0013).
 *
 * A meter covers the half-open date range [installedAt, removedAt). A null
 * installedAt is unbounded in the past and a null removedAt unbounded in the
 * future. The replacement day belongs to the NEW meter; the old meter's
 * closing reading may still be dated that day (readings are checked
 * separately, inclusive of removedAt).
 */
export type MeterPeriod = Pick<MeterRecord, "installedAt" | "removedAt">;

/** True when an empty range (installedAt === removedAt) covers no day at all. */
function isEmpty(p: MeterPeriod): boolean {
  return p.installedAt !== null && p.removedAt !== null && p.installedAt >= p.removedAt;
}

/** Whether two meter periods share at least one day. ISO dates compare as strings. */
export function meterPeriodsOverlap(a: MeterPeriod, b: MeterPeriod): boolean {
  if (isEmpty(a) || isEmpty(b)) return false;
  const aStartsBeforeBEnds = a.installedAt === null || b.removedAt === null || a.installedAt < b.removedAt;
  const bStartsBeforeAEnds = b.installedAt === null || a.removedAt === null || b.installedAt < a.removedAt;
  return aStartsBeforeBEnds && bStartsBeforeAEnds;
}

/** The first meter of the same connection (other than `candidate` itself) whose period overlaps it. */
export function findOverlappingMeter(
  meters: readonly Pick<MeterRecord, "id" | "connectionId" | "installedAt" | "removedAt">[],
  candidate: Pick<MeterRecord, "id" | "connectionId" | "installedAt" | "removedAt">,
) {
  return meters.find((m) => m.id !== candidate.id && m.connectionId === candidate.connectionId && meterPeriodsOverlap(m, candidate));
}

/** The earliest install date a new meter can have without overlapping earlier meters (latest removal date), or null. */
export function nextFreeInstallDate(meters: readonly MeterPeriod[]): string | null {
  return meters.reduce<string | null>((latest, m) => (m.removedAt && (!latest || m.removedAt > latest) ? m.removedAt : latest), null);
}

export const METER_PERIOD_OVERLAP =
  "These meter dates overlap another meter of this connection. Each day can belong to only one meter.";
