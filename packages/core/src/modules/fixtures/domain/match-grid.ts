import { type Score, type Settlement, settle } from "@smart-bet/analytics";
import type { MatchGridColumn } from "@smart-bet/contracts";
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

/** Prices from `min` to `max`, both included, as exact decimal strings. */
export type PriceWindow = { min: string; max: string };

/** How far a price may be from the typed value and still match (product owner, 2026-12-10). */
const ODDS_FILTER_TOLERANCE = new Decimal("0.001");

/** Odds as the column filter takes them: up to five whole digits and four decimals. */
const ODDS_VALUE = /^\d{1,5}(?:\.\d{1,4})?$/;

/**
 * The prices an odds column filter value matches: within the tolerance of it on either side,
 * ends included, whatever precision it is typed with, so "2.1" is 2.099 to 2.101. Not a prefix.
 * Null for anything but a plain decimal above 1.
 */
export function oddsFilterWindow(value: string): PriceWindow | null {
  if (!ODDS_VALUE.test(value)) return null;
  const typed = new Decimal(value);
  // Decimal odds are above 1; the odds_price CHECK refuses anything else.
  if (typed.lte(1)) return null;
  return {
    min: typed.minus(ODDS_FILTER_TOLERANCE).toFixed(),
    max: typed.plus(ODDS_FILTER_TOLERANCE).toFixed(),
  };
}

/** A price window per filtered column, or the columns whose value is not valid odds. */
export type OddsFilters =
  | { ok: true; prices: { column: GridColumn; window: PriceWindow }[] }
  | { ok: false; invalid: GridColumn[] };

/** The windows of the odds column filters given; a column without a value is not filtered. */
export function oddsFilters(values: Partial<Record<GridColumn, string>>): OddsFilters {
  const prices: { column: GridColumn; window: PriceWindow }[] = [];
  const invalid: GridColumn[] = [];
  for (const column of gridColumns) {
    const value = values[column];
    if (value === undefined) continue;
    const window = oddsFilterWindow(value);
    if (window) prices.push({ column, window });
    else invalid.push(column);
  }
  return invalid.length > 0 ? { ok: false, invalid } : { ok: true, prices };
}

/** How each column's outcome settled on the regular-time score. */
export const gridOutcomes = (score: Score): Record<GridColumn, Settlement> =>
  Object.fromEntries(
    gridColumns.map((column) => [column, settle(GRID_COLUMNS[column], score)]),
  ) as Record<GridColumn, Settlement>;
