import { isOddsFilterValue } from "@smart-bet/contracts";
import { Decimal } from "decimal.js";
import { type GridColumn, gridColumns, type PriceWindow } from "./match-grid.ts";

// Exact twins (docs/GLOSSARY.md, "Exact twins"): matches whose shown price on each chosen market
// equals the given odds once both are truncated to the thousandth (product owner, 2026-12-10).

/** Decimals kept before two odds are compared; the fourth and later are dropped, not rounded. */
const TWIN_DECIMALS = 3;
const TWIN_STEP = new Decimal(1).dividedBy(10 ** TWIN_DECIMALS);

/**
 * Odds truncated to the thousandth, exactly: "2.1005" is "2.100", "1.7" is "1.700". Throws a
 * TypeError for anything but a plain decimal above 1.
 */
export function truncateOdds(value: string): string {
  if (!isOddsFilterValue(value)) throw new TypeError(`Expected odds, got "${value}"`);
  return new Decimal(value)
    .toDecimalPlaces(TWIN_DECIMALS, Decimal.ROUND_DOWN)
    .toFixed(TWIN_DECIMALS);
}

/**
 * The prices whose truncation equals the value's: from the truncated value, included, to the next
 * thousandth, excluded, so 2.1 takes 2.1000 to 2.1009… and not 2.101. Null for anything but a
 * plain decimal above 1.
 */
export function twinWindow(value: string): PriceWindow | null {
  if (!isOddsFilterValue(value)) return null;
  const min = truncateOdds(value);
  return { min, max: new Decimal(min).plus(TWIN_STEP).toFixed(TWIN_DECIMALS), maxExcluded: true };
}

/**
 * The window of each chosen market, in column order. Every chosen market needs a value, and no
 * other column may have one; the query schema refuses both already.
 */
export function twinFilters(
  values: Partial<Record<GridColumn, string>>,
  markets: readonly GridColumn[],
): { column: GridColumn; window: PriceWindow }[] {
  if (markets.length === 0) throw new TypeError("A twins search needs at least one market");
  const extra = gridColumns.find(
    (column) => values[column] !== undefined && !markets.includes(column),
  );
  if (extra) throw new TypeError(`Column ${extra} is not a market of the twins search`);
  return gridColumns.flatMap((column) => {
    if (!markets.includes(column)) return [];
    const value = values[column];
    const window = value === undefined ? null : twinWindow(value);
    if (!window) throw new TypeError(`Expected odds for twins market ${column}, got "${value}"`);
    return [{ column, window }];
  });
}
