import { Decimal } from "decimal.js";

// A plain decimal as it crosses the API: optional minus, digits, optional fraction. Exponents,
// signs like "+", whitespace and "NaN"/"Infinity" are rejected before decimal.js sees them.
const DECIMAL_STRING = /^-?\d+(\.\d+)?$/;

// Odds are stored as numeric(9,4) (ADR-003, "Data").
const ODDS_MAX_DECIMALS = 4;
const ODDS_MIN_DECIMALS = 2;
const PROFIT_DECIMALS = 2;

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
  const fixed = parseDecimal(value, "Profit").toFixed(PROFIT_DECIMALS, Decimal.ROUND_HALF_UP);
  const rounded = new Decimal(fixed);
  if (rounded.isZero()) {
    return "0.00";
  }
  return rounded.isPositive() ? `+${fixed}` : fixed;
}
