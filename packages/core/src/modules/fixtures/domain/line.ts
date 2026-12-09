import { Decimal } from "decimal.js";

/**
 * The one stored form of a market's line (handicap or total): "" for a market without one,
 * otherwise the plain decimal without trailing zeros, so "2.50" and "2.5" are the same line and
 * "-0" is "0". odds_price.line has a CHECK for this form.
 */
export function canonicalLine(raw: string | null): string {
  if (raw === null || raw.trim() === "") return "";
  const line = new Decimal(raw.trim());
  if (!line.isFinite()) throw new Error(`Line "${raw}" is not a finite number`);
  // toFixed(), not toString(): toString writes small values in exponent form ("1e-7").
  return line.toFixed();
}
