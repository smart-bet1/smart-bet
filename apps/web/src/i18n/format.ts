import { displayOdds, displayProfit } from "@smart-bet/analytics";
import { createFormatter } from "next-intl";
import type { AppLocale } from "./locale.ts";

// The one place that decides the decimal separator users see for odds and profit. Rounding and
// decimals are defined in packages/analytics; this layer only localizes the result.
export const DECIMAL_SEPARATOR = ".";

function localizeSeparator(canonical: string): string {
  return DECIMAL_SEPARATOR === "." ? canonical : canonical.replace(".", DECIMAL_SEPARATOR);
}

/** Odds from a decimal string, e.g. "1.8500" → "1.85". Throws on invalid input. */
export function formatOdds(value: string): string {
  return localizeSeparator(displayOdds(value));
}

/** Profit from a decimal string, e.g. "2.4" → "+2.40". Throws on invalid input. */
export function formatProfit(value: string): string {
  return localizeSeparator(displayProfit(value));
}

// A UTC instant with an explicit offset; without one, Date would read it as server-local time.
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

export type DateFormatOptions = {
  locale: AppLocale;
  /** IANA zone the user sees, e.g. "Europe/Moscow". Required: there is no default zone. */
  timeZone: string;
};

function parseInstant(instant: string): Date {
  const date = new Date(instant);
  if (!ISO_INSTANT.test(instant) || Number.isNaN(date.getTime())) {
    throw new TypeError(`Expected an ISO 8601 instant with an offset, got "${instant}"`);
  }
  return date;
}

// next-intl reports formatting errors to onError and returns a fallback string; a wrong zone or
// instant must fail loudly instead of showing a plausible but wrong date.
function formatter(locale: AppLocale) {
  return createFormatter({
    locale,
    onError: (error) => {
      throw error;
    },
  });
}

/** Date and time, e.g. "07.12.2026, 15:30" for ru. */
export function formatDateTime(instant: string, { locale, timeZone }: DateFormatOptions): string {
  return formatter(locale).dateTime(parseInstant(instant), {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Calendar date, e.g. "07.12.2026" for ru. */
export function formatDate(instant: string, { locale, timeZone }: DateFormatOptions): string {
  return formatter(locale).dateTime(parseInstant(instant), {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}
