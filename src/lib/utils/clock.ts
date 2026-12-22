import { toDateKey, toLocalDateTime } from "@/domain/shared/time";

/** The current time in Pakistan, for form defaults and limits (request time). */
export function karachiNow(): { local: string; date: string } {
  const ms = Date.now();
  return { local: toLocalDateTime(ms), date: toDateKey(ms) };
}
