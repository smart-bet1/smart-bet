import { type DatePeriod, matchGridCursorSchema } from "@smart-bet/contracts";
import { calendarDate, calendarDayAt } from "../../lib/time-zone.ts";

// A rolling period resolved to the days it covers on the day the page is read. Pure: the day is
// given, so every rule is unit-tested.

/** The calendar days a period covers, `YYYY-MM-DD`, both included, as База's date filter reads. */
export type PeriodDays = { from: string; to: string };

const DAY_MS = 24 * 3_600_000;

const isoDay = (midnightUtc: number) => new Date(midnightUtc).toISOString().slice(0, 10);

/** The same day `months` earlier; a day the earlier month lacks becomes its last, 31 May → 28 Feb. */
function monthsBefore(midnightUtc: number, months: number): number {
  const date = new Date(midnightUtc);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() - months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay));
}

/**
 * The days a period covers through `today`, included: "7d" and "30d" the 7 or 30 days ending
 * today, "3m" from the same day 3 months ago, "ytd" from 1 January. Null if `today` is not a date.
 */
export function periodDays(period: DatePeriod, today: string): PeriodDays | null {
  const midnight = calendarDate(today);
  if (midnight === null) return null;
  const from = {
    "7d": () => midnight - 6 * DAY_MS,
    "30d": () => midnight - 29 * DAY_MS,
    "3m": () => monthsBefore(midnight, 3),
    ytd: () => Date.UTC(new Date(midnight).getUTCFullYear(), 0, 1),
  }[period]();
  return { from: isoDay(from), to: today };
}

/**
 * The moment a page is read as of: its `asOf`, else the one its cursor carries, else `now`. A
 * date `YYYY-MM-DD` is the start of that day in UTC, as the API reads it.
 */
function momentOf(search: { asOf?: string; cursor?: string; before?: string }, now: number) {
  if (search.asOf !== undefined) {
    const day = calendarDate(search.asOf);
    const instant = day ?? Date.parse(search.asOf);
    if (!Number.isNaN(instant)) return instant;
  }
  const cursor = matchGridCursorSchema.safeParse(search.cursor ?? search.before);
  return cursor.success ? cursor.data.asOf.getTime() : now;
}

/**
 * The day a period ends on, in the user's zone: the day of the page's moment, so a link that
 * pins its moment, or a later page of a search, covers the same days on any day it is opened.
 */
export function periodToday(
  search: { asOf?: string; cursor?: string; before?: string },
  timeZone: string,
  now: number,
): string {
  return calendarDayAt(momentOf(search, now), timeZone);
}
