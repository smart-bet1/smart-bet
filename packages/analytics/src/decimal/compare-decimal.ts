import { Decimal } from "decimal.js";

// A plain decimal as it crosses the API: optional minus, digits, optional fraction.
const DECIMAL_STRING = /^-?\d+(\.\d+)?$/;

/**
 * Orders two decimal strings by value (-1, 0 or 1), for sorting odds, stakes or profit exactly:
 * "2.1875" < "2.50" and "2.5" equals "2.50". Throws on anything but a plain decimal string.
 */
export function compareDecimal(a: string, b: string): -1 | 0 | 1 {
  for (const value of [a, b]) {
    if (!DECIMAL_STRING.test(value)) {
      throw new TypeError(`Expected a plain decimal string, got "${value}"`);
    }
  }
  return new Decimal(a).cmp(b) as -1 | 0 | 1;
}
