// The user's time zone: the browser's IANA zone, which the page learns from a cookie the browser
// sets (time-zone-cookie.tsx) and the server reads (request-time-zone.ts), and calendar days in
// it. Pure, so both sides and the tests share it.

/** The cookie that carries the browser's zone to the server. */
export const TIME_ZONE_COOKIE = "tz";

/** The zone shown while the browser's is unknown: a first load before the cookie, or no JS. */
export const FALLBACK_TIME_ZONE = "UTC";

// IANA names are short ASCII paths ("America/Argentina/Buenos_Aires", "Etc/GMT+3"); anything else
// is refused before Intl sees it.
const ZONE_NAME = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){0,2}$/;

/**
 * The zone's canonical name if Intl knows it ("europe/moscow" → "Europe/Moscow"), else null. The
 * cookie is user input, so it is always checked.
 */
export function validTimeZone(value: string | undefined): string | null {
  if (value === undefined || value.length > 64 || !ZONE_NAME.test(value)) return null;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Midnight UTC of a calendar date `YYYY-MM-DD` in ms; null for anything that is not one. */
export function calendarDate(date: string): number | null {
  const match = DATE.exec(date);
  if (match === null) return null;
  const [, year, month, day] = match.map(Number) as [number, number, number, number];
  const midnightUtc = Date.UTC(year, month - 1, day);
  // Date rolls an impossible date such as 2026-02-30 over; it is refused instead.
  return new Date(midnightUtc).toISOString().slice(0, 10) === date ? midnightUtc : null;
}
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const wallClocks = new Map<string, Intl.DateTimeFormat>();

/** The calendar date and the zone's offset from UTC at an instant. */
function wallClock(instant: number, timeZone: string): { date: string; offsetMs: number } {
  let format = wallClocks.get(timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    wallClocks.set(timeZone, format);
  }
  const part = Object.fromEntries(
    format.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]),
  );
  const [year, month, day, hour, minute, second] = [
    part.year,
    part.month,
    part.day,
    part.hour,
    part.minute,
    part.second,
  ].map(Number) as [number, number, number, number, number, number];
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return {
    date: `${part.year}-${part.month}-${part.day}`,
    offsetMs: asUtc - Math.floor(instant / 1000) * 1000,
  };
}

/**
 * The first instant of a calendar day `YYYY-MM-DD` in a zone, as an ISO instant; null for
 * anything that is not a real date. Usually local midnight; on a day whose midnight a DST change
 * skips, the moment the clocks jump.
 */
export function startOfDay(date: string, timeZone: string): string | null {
  const midnightUtc = calendarDate(date);
  if (midnightUtc === null) return null;
  // The zone's offsets around that day: at most one change falls within a day either side. Each
  // gives a candidate; the earliest that falls on the day is its start.
  const offsets = new Set(
    [-DAY_MS, 0, DAY_MS].map((shift) => wallClock(midnightUtc + shift, timeZone).offsetMs),
  );
  const starts = [...offsets]
    .map((offset) => midnightUtc - offset)
    .filter((instant) => wallClock(instant, timeZone).date === date);
  if (starts.length === 0) return null;
  return new Date(Math.min(...starts)).toISOString();
}

/** The calendar date `YYYY-MM-DD` in a zone at an instant given in ms. */
export function calendarDayAt(instant: number, timeZone: string): string {
  return wallClock(instant, timeZone).date;
}
