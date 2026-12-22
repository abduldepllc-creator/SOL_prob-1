import type {
  ConnectionRecord,
  ConnectionRecordPatch,
  NewConnectionRecord,
} from "@/domain/connections/types";
import type { Result } from "@/types/result";

/**
 * Electricity connections are user-owned. Every method takes the acting
 * user's id and only ever touches that user's rows. A record owned by someone
 * else is reported as NOT_FOUND (never FORBIDDEN) so existence is not leaked.
 * This mirrors the row level security policies in the database.
 */
export interface ConnectionRepository {
  listByUser(userId: string): Promise<ConnectionRecord[]>;
  getById(userId: string, id: string): Promise<Result<ConnectionRecord>>;
  create(userId: string, data: NewConnectionRecord): Promise<Result<ConnectionRecord>>;
  update(userId: string, id: string, patch: ConnectionRecordPatch): Promise<Result<ConnectionRecord>>;
  delete(userId: string, id: string): Promise<Result<{ id: string }>>;
  /** True if the user already has a connection with this reference fingerprint. */
  existsWithReferenceFingerprint(
    userId: string,
    fingerprint: string,
    excludeConnectionId?: string,
  ): Promise<boolean>;
}
