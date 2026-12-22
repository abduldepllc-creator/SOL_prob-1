import type { MeterRecord } from "@/domain/connections/types";

/**
 * Meters belong to a connection (and therefore to its owner). Reads are
 * scoped by the acting user's id; another user's meters are never returned.
 * Meters are created and corrected through ConnectionRepository so the
 * connection and its meter always change together.
 */
export interface MeterRepository {
  /** All meters of one of the user's connections, oldest first. Empty if not theirs. */
  listByConnection(userId: string, connectionId: string): Promise<MeterRecord[]>;
  /** The active meter (removedAt === null) of each of the user's connections. */
  listActiveByUser(userId: string): Promise<MeterRecord[]>;
}
