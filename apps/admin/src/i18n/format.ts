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

const instant = (value: string): Date => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError(`Expected an ISO instant, got "${value}"`);
  return date;
};

/** A UTC calendar day, `YYYY-MM-DD`, e.g. "07.12.2026". */
export function formatDay(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new TypeError(`Expected YYYY-MM-DD, got "${day}"`);
  return format.dateTime(instant(`${day}T00:00:00.000Z`), {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** An instant in UTC with the zone named, e.g. "07.12.2026, 12:30 UTC". */
export function formatInstant(value: string): string {
  return format.dateTime(instant(value), {
    timeZone: TIME_ZONE,
    timeZoneName: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
