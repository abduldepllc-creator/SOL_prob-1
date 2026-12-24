/**
 * Calendar and time-zone helpers. Every day, week and month boundary in
 * BijliWise is defined in the app time zone (Asia/Karachi), never in UTC or
 * the server's local zone. Instants are epoch milliseconds or ISO strings;
 * calendar dates are "YYYY-MM-DD" keys and months are "YYYY-MM" keys.
 *
 * Offsets are derived from the IANA database through Intl, so the helpers
 * stay correct even if Pakistan reintroduces daylight saving time.
 */

export const APP_TIME_ZONE = "Asia/Karachi";
export const MS_PER_MINUTE = 60_000;
export const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 86_400_000;

export type DateKey = string; // "YYYY-MM-DD"
export type MonthKey = string; // "YYYY-MM"

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_KEY = /^(\d{4})-(\d{2})$/;
const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function zonedParts(ms: number, timeZone = APP_TIME_ZONE): ZonedParts {
  const parts: Record<string, number> = {};
  for (const p of formatter(timeZone).formatToParts(new Date(ms))) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour, minute: parts.minute, second: parts.second };
}

/** Offset of the zone from UTC at an instant, in milliseconds (Asia/Karachi: +5h). */
export function zoneOffsetMs(ms: number, timeZone = APP_TIME_ZONE): number {
  const p = zonedParts(ms, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, "0");
}

export function isDateKey(value: string): boolean {
  const m = DATE_KEY.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

export function isMonthKey(value: string): boolean {
  const m = MONTH_KEY.exec(value);
  return Boolean(m) && Number(m![2]) >= 1 && Number(m![2]) <= 12;
}

/** Calendar date of an instant in the zone. */
export function toDateKey(ms: number, timeZone = APP_TIME_ZONE): DateKey {
  const p = zonedParts(ms, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** "YYYY-MM-DDTHH:mm" wall-clock time in the zone, e.g. for <input type="datetime-local">. */
export function toLocalDateTime(ms: number, timeZone = APP_TIME_ZONE): string {
  const p = zonedParts(ms, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * Converts a wall-clock time in the zone to an instant. Returns null for
 * malformed input or a time that does not exist in the zone (DST gap).
 */
export function zonedLocalToInstant(local: string, timeZone = APP_TIME_ZONE): number | null {
  const m = LOCAL_DATE_TIME.exec(local);
  if (!m || !isDateKey(`${m[1]}-${m[2]}-${m[3]}`)) return null;
  const [hour, minute, second] = [Number(m[4]), Number(m[5]), Number(m[6] ?? 0)];
  if (hour > 23 || minute > 59 || second > 59) return null;
  const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hour, minute, second);
  // Two passes settle the offset around transitions.
  let guess = wall - zoneOffsetMs(wall, timeZone);
  guess = wall - zoneOffsetMs(guess, timeZone);
  return toLocalDateTime(guess, timeZone) === `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` ? guess : null;
}

/** Instant at which a calendar day starts in the zone. */
export function startOfDay(date: DateKey, timeZone = APP_TIME_ZONE): number {
  const instant = zonedLocalToInstant(`${date}T00:00`, timeZone);
  if (instant === null) throw new RangeError(`Invalid date ${date}`);
  return instant;
}

export function addDays(date: DateKey, days: number): DateKey {
  const m = DATE_KEY.exec(date);
  if (!m) throw new RangeError(`Invalid date ${date}`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Whole calendar days from a to b (b - a). */
export function daysBetween(a: DateKey, b: DateKey): number {
  const parse = (k: DateKey) => {
    const m = DATE_KEY.exec(k)!;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };
  return Math.round((parse(b) - parse(a)) / MS_PER_DAY);
}

export function toMonthKey(date: DateKey): MonthKey {
  return date.slice(0, 7);
}

/** Monday that starts the ISO week containing the date. */
export function startOfWeek(date: DateKey): DateKey {
  const m = DATE_KEY.exec(date)!;
  const weekday = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay(); // 0 = Sunday
  return addDays(date, -((weekday + 6) % 7));
}

export function firstOfMonth(month: MonthKey): DateKey {
  return `${month}-01`;
}

export function addMonths(month: MonthKey, months: number): MonthKey {
  const m = MONTH_KEY.exec(month)!;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + months, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "1 Feb 2026": a calendar day for display, independent of locale and time zone. */
export function formatDayKey(date: DateKey): string {
  const m = DATE_KEY.exec(date);
  if (!m) throw new RangeError(`Invalid date ${date}`);
  return `${Number(m[3])} ${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}`;
}
