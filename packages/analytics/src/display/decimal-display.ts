import { Decimal } from "decimal.js";

// A plain decimal as it crosses the API: optional minus, digits, optional fraction. Exponents,
// signs like "+", whitespace and "NaN"/"Infinity" are rejected before decimal.js sees them.
const DECIMAL_STRING = /^-?\d+(\.\d+)?$/;

// Odds are stored as numeric(9,4) (ADR-003, "Data").
const ODDS_MAX_DECIMALS = 4;
const ODDS_MIN_DECIMALS = 2;
const PROFIT_DECIMALS = 2;
const PERCENT_DECIMALS = 2;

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

/**
 * Profit for display: two decimals, half away from zero, with an explicit sign ("+2.40",
 * "-1.00"). Zero, including a value that rounds to zero, is "0.00" without a sign. Returns a
 * canonical dot string; the web layer localizes the separator.
 */
export function displayProfit(value: string): string {
  return signedFixed(parseDecimal(value, "Profit"), PROFIT_DECIMALS);
}

/**
 * A rate already expressed in percent, such as ROI ("12.345" → "+12.35"): two decimals, half away
 * from zero, explicit sign, zero unsigned. The input is percent, not a fraction: "0.12" is 0.12%.
 * Returns a canonical dot string without the percent sign; the web layer adds it.
 */
export function displayPercent(value: string): string {
  return signedFixed(parseDecimal(value, "Percent"), PERCENT_DECIMALS);
}

function signedFixed(value: Decimal, decimals: number): string {
  const fixed = value.toFixed(decimals, Decimal.ROUND_HALF_UP);
  const rounded = new Decimal(fixed);
  if (rounded.isZero()) {
    return new Decimal(0).toFixed(decimals);
  }
  return rounded.isPositive() ? `+${fixed}` : fixed;
}
