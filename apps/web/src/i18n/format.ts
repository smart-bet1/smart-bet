import { displayOdds, displayPercent, displayProfit } from "@smart-bet/analytics";
import { createFormatter } from "next-intl";
import type { AppLocale } from "./locale.ts";

// The one place that decides the decimal separator users see for odds and profit. Rounding and
// decimals are defined in packages/analytics, which returns canonical dot strings.
const DECIMAL_SEPARATOR = ".";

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

/** A percent rate from a decimal string in percent, e.g. "12.345" → "+12.35". No "%" sign. */
export function formatPercent(value: string): string {
  return localizeSeparator(displayPercent(value));
}

// An instant with an explicit offset (Z or ±hh:mm); without one, Date would read it as
// server-local time.
const ISO_INSTANT =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-](\d{2}):(\d{2}))$/;

export type DateFormatOptions = {
  locale: AppLocale;
  /** IANA zone the user sees, e.g. "Europe/Moscow". Required: there is no default zone. */
  timeZone: string;
};

// Date silently rolls impossible fields over (Feb 30 → Mar 2, 24:00 → next day), so each field
// is range-checked before parsing.
function parseInstant(instant: string): Date {
  const match = ISO_INSTANT.exec(instant);
  const [year, month, day, hour, minute, second = 0, offsetHour = 0, offsetMinute = 0] = (
    match?.slice(1) ?? []
  ).map((field) => (field === undefined ? undefined : Number(field)));
  const valid =
    match !== null &&
    year !== undefined &&
    month !== undefined &&
    day !== undefined &&
    hour !== undefined &&
    minute !== undefined &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= new Date(Date.UTC(year, month, 0)).getUTCDate() &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59 &&
    offsetHour <= 23 &&
    offsetMinute <= 59;
  if (!valid) {
    throw new TypeError(`Expected an ISO 8601 instant with an offset, got "${instant}"`);
  }
  return new Date(instant);
}

// next-intl reports formatting errors to onError and returns a fallback string; a wrong zone or
// instant must fail loudly instead of showing a plausible but wrong date.
const formatters = new Map<AppLocale, ReturnType<typeof createFormatter>>();

function formatter(locale: AppLocale) {
  let format = formatters.get(locale);
  if (format === undefined) {
    format = createFormatter({
      locale,
      onError: (error) => {
        throw error;
      },
    });
    formatters.set(locale, format);
  }
  return format;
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
