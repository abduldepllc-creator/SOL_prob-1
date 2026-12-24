import type { AlertDismissalRecord } from "@/domain/alerts/types";
import type { Result } from "@/types/result";

/**
 * Which alerts a user dismissed (migration 0022). Every call is scoped by the acting user's id: another user's
 * connection or dismissal is "not found". Rows are never deleted by the user; they go with the connection.
 */
export interface AlertDismissalRepository {
  /** Every dismissal of the user's connections. */
  listByUser(userId: string): Promise<AlertDismissalRecord[]>;
  /**
   * Records a dismissal: the first one (count 1), or a second one after the alert came back (count 2, the new
   * severity). VALIDATION when the key is malformed or the alert was already dismissed twice.
   */
  dismiss(userId: string, connectionId: string, alertKey: string, severity: number): Promise<Result<AlertDismissalRecord>>;
}
