import { Decimal } from "decimal.js";

// A plain decimal as it crosses the API: optional minus, digits, optional fraction. Exponents,
// signs like "+", whitespace and "NaN"/"Infinity" are rejected before decimal.js sees them.
const DECIMAL_STRING = /^-?\d+(\.\d+)?$/;

// Odds are stored as numeric(9,4) (ADR-003, "Data").
const ODDS_MAX_DECIMALS = 4;
const ODDS_MIN_DECIMALS = 2;
const PROFIT_DECIMALS = 2;
const PERCENT_DECIMALS = 2;
const PERCENT = 100;

function parseDecimal(value: string, what: string): Decimal {
  if (!DECIMAL_STRING.test(value)) {
    throw new TypeError(`${what} must be a plain decimal string, got "${value}"`);
  }
  return new Decimal(value);
}

/**
 * Odds for display, as received: at least two decimals, at most four, trailing zeros beyond the
 * second dropped ("2.1" → "2.10", "1.8500" → "1.85", "3.125" → "3.125"). Never rounds: odds with
 * more than four significant decimals are invalid input. Returns a canonical dot string; the web
 * layer localizes the separator.
 */
export function displayOdds(value: string): string {
  const odds = parseDecimal(value, "Odds");
  if (odds.lte(0)) {
    throw new RangeError(`Odds must be positive, got "${value}"`);
  }
  const decimals = odds.decimalPlaces();
  if (decimals > ODDS_MAX_DECIMALS) {
    throw new RangeError(`Odds have at most ${ODDS_MAX_DECIMALS} decimals, got "${value}"`);
  }
  return odds.toFixed(Math.max(decimals, ODDS_MIN_DECIMALS));
}

/** Sign of a value as displayed: a value that rounds to zero is "zero". */
export type DisplaySign = "positive" | "negative" | "zero";

/** A display string with the sign it shows, so callers colour by sign without parsing text. */
export type SignedDisplay = { text: string; sign: DisplaySign };

/**
 * Profit for display: two decimals, half away from zero, with an explicit sign ("+2.40",
 * "-1.00"). Zero, including a value that rounds to zero, is "0.00" without a sign. Returns a
 * canonical dot string; the web layer localizes the separator.
 */
export function displayProfit(value: string): string {
  return signedProfit(value).text;
}

/** `displayProfit` with the sign it shows. */
export function signedProfit(value: string): SignedDisplay {
  return signedFixed(parseDecimal(value, "Profit"), PROFIT_DECIMALS);
}

/**
 * ROI for display, from the fraction profit / total staked (docs/GLOSSARY.md, "ROI"), in percent:
 * "0.0412" → "+4.12". Two decimals, half away from zero, explicit sign, zero unsigned. Returns a
 * canonical dot string without the percent sign; the web layer adds it.
 */
export function signedRoi(fraction: string): SignedDisplay {
  return signedFixed(parseDecimal(fraction, "ROI").times(PERCENT), PERCENT_DECIMALS);
}

/**
 * A frequency such as hit rate, from a fraction in [0, 1], in percent without a sign:
 * "0.45" → "45.00". Two decimals, half away from zero. Throws outside [0, 1].
 */
export function displayRate(fraction: string): string {
  const rate = parseDecimal(fraction, "Rate");
  if (rate.lt(0) || rate.gt(1)) {
    throw new RangeError(`Rate must be a fraction in [0, 1], got "${fraction}"`);
  }
  return rate.times(PERCENT).toFixed(PERCENT_DECIMALS, Decimal.ROUND_HALF_UP);
}

function signedFixed(value: Decimal, decimals: number): SignedDisplay {
  const fixed = value.toFixed(decimals, Decimal.ROUND_HALF_UP);
  const rounded = new Decimal(fixed);
  if (rounded.isZero()) {
    return { text: new Decimal(0).toFixed(decimals), sign: "zero" };
  }
  return rounded.isPositive()
    ? { text: `+${fixed}`, sign: "positive" }
    : { text: fixed, sign: "negative" };
}
