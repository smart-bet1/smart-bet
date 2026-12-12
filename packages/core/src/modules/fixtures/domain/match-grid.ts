import { type Score, type Settlement, settle } from "@smart-bet/analytics";
import { isOddsFilterValue, type MatchGridColumn } from "@smart-bet/contracts";
import { Decimal } from "decimal.js";

// The historical match grid: one row per fixture, one price per odds column, as of a moment
// (docs/architecture/match-grid-read-model.md).

/** Where each odds column of the grid reads its price: one market, line and outcome. */
export const GRID_COLUMNS = {
  home: { market: "1x2", line: "", outcome: "home" },
  draw: { market: "1x2", line: "", outcome: "draw" },
  away: { market: "1x2", line: "", outcome: "away" },
  over2_5: { market: "totals", line: "2.5", outcome: "over" },
  under2_5: { market: "totals", line: "2.5", outcome: "under" },
  bttsYes: { market: "btts", line: "", outcome: "yes" },
  bttsNo: { market: "btts", line: "", outcome: "no" },
  asianHome0: { market: "asian_handicap", line: "0", outcome: "home" },
  asianAway0: { market: "asian_handicap", line: "0", outcome: "away" },
  over1_5: { market: "totals", line: "1.5", outcome: "over" },
  under1_5: { market: "totals", line: "1.5", outcome: "under" },
  over3_5: { market: "totals", line: "3.5", outcome: "over" },
  under3_5: { market: "totals", line: "3.5", outcome: "under" },
  homeOrDraw: { market: "double_chance", line: "", outcome: "home_or_draw" },
  awayOrDraw: { market: "double_chance", line: "", outcome: "away_or_draw" },
} as const satisfies Record<MatchGridColumn, { market: string; line: string; outcome: string }>;

export type GridColumn = keyof typeof GRID_COLUMNS;

export const gridColumns = Object.keys(GRID_COLUMNS) as GridColumn[];

/** One grid row. A price is the exact decimal as stored; null when the market is not known. */
export type GridRow = {
  id: string;
  kickoffAt: Date;
  championship: { id: string; name: string };
  home: { id: string; name: string };
  away: { id: string; name: string };
  result: { homeGoals: number; awayGoals: number } | null;
  odds: Record<GridColumn, string | null>;
};

/** Keyset position: the last row of a page; the next page starts after it. */
export type GridCursor = { kickoffAt: Date; id: string };

/** Prices from `min`, included, to `max`, excluded, as exact decimal strings. */
export type PriceWindow = { min: string; max: string };

/**
 * The prices an odds column filter value matches: those that equal it once cut to as many
 * decimals as it has without trailing zeros (docs/GLOSSARY.md, "Odds filter"). From the value,
 * included, to one step of its last decimal more, excluded: "3" and "3.00" are 3 to 4, "2.10" is
 * 2.1 to 2.2, "2.157" is 2.157 to 2.158. Null for anything but a plain decimal above 1.
 */
export function oddsFilterWindow(value: string): PriceWindow | null {
  // The odds_price CHECK keeps stored odds above 1 too.
  if (!isOddsFilterValue(value)) return null;
  // Decimal drops trailing zeros, so its decimal places are the significant ones.
  const typed = new Decimal(value);
  const step = new Decimal(10).pow(-typed.decimalPlaces());
  return { min: typed.toFixed(), max: typed.plus(step).toFixed() };
}

/** The windows of the odds column filters given; a column without a value is not filtered. */
export function oddsFilters(
  values: Partial<Record<GridColumn, string>>,
): { column: GridColumn; window: PriceWindow }[] {
  return gridColumns.flatMap((column) => {
    const value = values[column];
    if (value === undefined) return [];
    const window = oddsFilterWindow(value);
    if (!window) throw new TypeError(`Expected odds for column ${column}, got "${value}"`);
    return [{ column, window }];
  });
}

/** How each column's outcome settled on the regular-time score. */
export const gridOutcomes = (score: Score): Record<GridColumn, Settlement> =>
  Object.fromEntries(
    gridColumns.map((column) => [column, settle(GRID_COLUMNS[column], score)]),
  ) as Record<GridColumn, Settlement>;
