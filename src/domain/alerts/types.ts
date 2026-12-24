/** Persistence shape — mirrors public.alert_dismissals (migration 0022). Alerts themselves are never stored. */
export interface AlertDismissalRecord {
  userId: string;
  connectionId: string;
  /** The alert's key: type, then its cycle or bill and event, e.g. "budget:2026-11-24:<budget id>". */
  alertKey: string;
  /** The alert's severity when it was last dismissed. */
  severity: number;
  /** 1 after the first dismissal, 2 after the alert came back (worse) and was dismissed again. */
  dismissCount: number;
  dismissedAt: string;
  createdAt: string;
  updatedAt: string;
}

/** Mirrors the alert_dismissals_key_format check. */
export const ALERT_KEY = /^[a-z_]+:[a-z0-9:._-]{1,160}$/;
/** Mirrors alert_dismissals_count_range: dismissed at most twice. */
export const MAX_DISMISS_COUNT = 2;
