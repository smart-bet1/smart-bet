import { accessUntilDateSchema } from "@smart-bet/contracts";
import { createFormatter } from "next-intl";
import { defaultLocale } from "./locale.ts";

// Admin shows every date in UTC: access dates are UTC days (docs/adr/006-access-expiry-and-
// entitlements.md), and one zone for every date on the screen keeps them comparable.
const TIME_ZONE = "UTC";

// next-intl reports bad input to onError and returns a fallback string; a wrong date must fail
// loudly instead of showing a plausible one.
const format = createFormatter({
  locale: defaultLocale,
  onError: (error) => {
    throw error;
  },
});

// An instant with an explicit offset (Z or ±hh:mm); without one, Date reads it as server-local
// time. Impossible fields (Feb 30, 24:00) are refused field by field below.
const ISO_INSTANT =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function parseInstant(value: string): Date {
  const match = ISO_INSTANT.exec(value);
  const date = new Date(value);
  const [, day = "", hour = "", minute = ""] = match ?? [];
  // Date rolls impossible fields over (Feb 30 → Mar 2) instead of refusing them.
  if (
    match === null ||
    Number.isNaN(date.getTime()) ||
    !accessUntilDateSchema.safeParse(day).success ||
    Number(hour) > 23 ||
    Number(minute) > 59
  )
    throw new TypeError(`Expected an ISO 8601 instant with an offset, got "${value}"`);
  return date;
}

/** Formats a UTC day given as `YYYY-MM-DD`, e.g. "2026-12-07" → "07.12.2026". */
export function formatDay(day: string): string {
  if (!accessUntilDateSchema.safeParse(day).success)
    throw new TypeError(`Expected a day as YYYY-MM-DD, got "${day}"`);
  return format.dateTime(new Date(`${day}T00:00:00.000Z`), {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/**
 * An instant in UTC with the zone named, e.g. "2026-12-07T12:30:05Z" → "07.12.2026, 12:30 UTC",
 * or with `seconds` → "07.12.2026, 12:30:05 UTC".
 */
export function formatInstant(value: string, { seconds = false } = {}): string {
  return format.dateTime(parseInstant(value), {
    timeZone: TIME_ZONE,
    timeZoneName: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
  });
}
