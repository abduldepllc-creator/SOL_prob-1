import type {
  ActiveMeterPatch,
  ConnectionRecord,
  ConnectionRecordPatch,
  NewConnectionRecord,
  NewMeterRecord,
} from "@/domain/connections/types";
import type { DocumentRecord } from "@/domain/files/types";
import type { Result } from "@/types/result";

/**
 * Electricity connections are user-owned. Every method takes the acting
 * user's id and only ever touches that user's rows. A record owned by someone
 * else is reported as NOT_FOUND (never FORBIDDEN) so existence is not leaked.
 * This mirrors the row level security policies in the database.
 *
 * Writes that span a connection and its meter are atomic: either both
 * changes are stored or neither is.
 */
export interface ConnectionRepository {
  listByUser(userId: string): Promise<ConnectionRecord[]>;
  getById(userId: string, id: string): Promise<Result<ConnectionRecord>>;
  /** Creates the connection together with its first (active) meter. */
  create(userId: string, data: NewConnectionRecord, firstMeter: NewMeterRecord): Promise<Result<ConnectionRecord>>;
  /**
   * Updates the connection and, when `activeMeter` is given, corrects the
   * active meter in place (or creates one if the connection has none).
   * Refused with CONFLICT if that would change the metering mode or
   * multiplier of a meter that already has readings (historical usage).
   */
  update(
    userId: string,
    id: string,
    patch: ConnectionRecordPatch,
    activeMeter?: ActiveMeterPatch,
  ): Promise<Result<ConnectionRecord>>;
  /** Deletes the connection with its meters, readings, bills and documents; returns the documents so their files can be removed. */
  delete(userId: string, id: string): Promise<Result<{ id: string; documents: DocumentRecord[] }>>;
}
