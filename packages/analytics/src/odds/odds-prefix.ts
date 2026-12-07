import { Decimal } from "decimal.js";

// The odds prefix filter of the data grid: it matches odds whose integer part and first N decimals
// (N = decimals typed) equal the input, i.e. the odds truncated to N decimals. "2.1" finds 2.10,
// 2.15 and 2.195 (every odds in [2.1, 2.2)); "2" finds 2.00 to 2.9999 but not 20.00.

/** What a prefix filter input means: no filter, unusable input, or a half-open odds range. */
export type OddsPrefixFilter =
  | { kind: "empty" }
  | { kind: "invalid" }
  | {
      kind: "range";
      /** Lowest matching odds, inclusive, as a canonical decimal string. */
      gte: string;
      /** First odds above the range, exclusive, as a canonical decimal string. */
      lt: string;
    };

export type OddsPrefixRange = Extract<OddsPrefixFilter, { kind: "range" }>;

// Odds are numeric(9,4) (ADR-003 "Data"): at most five integer digits and four decimals, so a
// longer input matches nothing. Odds are above 1, so the integer part is never 0 or zero-padded.
const PREFIX = /^([1-9]\d{0,4})(?:[.,](\d{0,4}))?$/;
const ODDS = /^\d+(\.\d+)?$/;

/**
 * Parses a prefix filter input. Surrounding whitespace is ignored and a comma is the same as a dot.
 * Each typed decimal narrows the range by a factor of ten:
 * "2" and "2." → [2, 3); "2.1" → [2.1, 2.2); "2.15" → [2.15, 2.16); "2.1500" → [2.15, 2.1501).
 */
export function parseOddsPrefix(input: string): OddsPrefixFilter {
  const trimmed = input.trim();
  if (trimmed === "") return { kind: "empty" };
  const match = PREFIX.exec(trimmed);
  if (match === null) return { kind: "invalid" };
  const [, integer = "", fraction = ""] = match;
  const decimals = fraction.length;
  const gte = new Decimal(decimals === 0 ? integer : `${integer}.${fraction}`);
  const lt = gte.plus(new Decimal(10).pow(-decimals));
  return { kind: "range", gte: gte.toFixed(decimals), lt: lt.toFixed(decimals) };
}

/** True when odds (a plain decimal string, as they cross the API) fall in the prefix range. */
export function isOddsInPrefixRange(odds: string, range: OddsPrefixRange): boolean {
  if (!ODDS.test(odds)) {
    throw new TypeError(`Odds must be a plain decimal string, got "${odds}"`);
  }
  const value = new Decimal(odds);
  return value.gte(range.gte) && value.lt(range.lt);
}
