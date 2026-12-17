import {
  displayOdds,
  displayProfit,
  displayRate,
  type SignedDisplay,
  signedProfit,
  signedRoi,
} from "@smart-bet/analytics";
import { createFormatter } from "next-intl";
import type { AppLocale } from "./locale.ts";

// The one place that decides the decimal separator users see for odds and profit. Rounding and
// decimals are defined in packages/analytics, which returns canonical dot strings.
const DECIMAL_SEPARATOR = ".";

// No-break space: what Intl.NumberFormat("ru") puts between thousands, so profit and percent
// group exactly like sample sizes ("1 234 ставки"). format.test.ts checks the two match.
const GROUP_SEPARATOR = "\u00a0";
const CANONICAL_PARTS = /^([+-]?)(\d+)(\.\d+)?$/;

function localizeSeparator(canonical: string): string {
  return DECIMAL_SEPARATOR === "." ? canonical : canonical.replace(".", DECIMAL_SEPARATOR);
}

// Groups the integer digits of a canonical decimal string as text: the value never becomes a JS
// number, so no precision is lost.
function localizeGrouped(canonical: string): string {
  const match = CANONICAL_PARTS.exec(canonical);
  if (match === null) throw new TypeError(`Expected a canonical decimal, got "${canonical}"`);
  const [, sign = "", integer = "", fraction = ""] = match;
  const grouped = integer.replace(/\B(?=(?:\d{3})+$)/g, GROUP_SEPARATOR);
  return localizeSeparator(`${sign}${grouped}${fraction}`);
}

/** Odds from a decimal string, e.g. "1.8500" → "1.85". Throws on invalid input. */
export function formatOdds(value: string): string {
  return localizeSeparator(displayOdds(value));
}

/** Profit from a decimal string, e.g. "1234.5" → "+1 234.50". Throws on invalid input. */
export function formatProfit(value: string): string {
  return localizeGrouped(displayProfit(value));
}

/** Profit with its sign, for colouring by sign. Throws on invalid input. */
export function formatSignedProfit(value: string): SignedDisplay {
  const { text, sign } = signedProfit(value);
  return { text: localizeGrouped(text), sign };
}

/** ROI from a fraction, in percent with its sign: "0.0412" → "+4.12". No "%" sign. */
export function formatSignedRoi(fraction: string): SignedDisplay {
  const { text, sign } = signedRoi(fraction);
  return { text: localizeGrouped(text), sign };
}

/** A frequency such as hit rate, from a fraction in [0, 1]: "0.45" → "45.00". No "%" sign. */
export function formatRate(fraction: string): string {
  return localizeGrouped(displayRate(fraction));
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
function readInstant(instant: string): Date | null {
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
  return valid ? new Date(instant) : null;
}

function parseInstant(instant: string): Date {
  const date = readInstant(instant);
  if (date === null) {
    throw new TypeError(`Expected an ISO 8601 instant with an offset, got "${instant}"`);
  }
  return date;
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

/** An exact kickoff bound to millisecond precision, or null if URL input is not an instant. */
export function formatKickoffInstant(
  instant: string,
  { locale, timeZone }: DateFormatOptions,
): string | null {
  const date = readInstant(instant);
  if (date === null) return null;
  const milliseconds = date.getUTCMilliseconds() !== 0;
  return formatter(locale).dateTime(date, {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    ...(milliseconds && { fractionalSecondDigits: 3 }),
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
