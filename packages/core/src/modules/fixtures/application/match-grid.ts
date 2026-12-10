import type { Score, Settlement } from "@smart-bet/analytics";
import type { TeamSide } from "@smart-bet/contracts";
import {
  type GridColumn,
  type GridCursor,
  type GridRow,
  gridOutcomes,
  oddsFilters,
  type PriceWindow,
} from "../domain/match-grid.ts";

/** Every filter given must match. A price window applies to the column's price as of `asOf`. */
export type GridFilter = {
  championshipId?: string | undefined;
  /** The team at home or away; `side` narrows it to one of them. */
  teamId?: string | undefined;
  side?: TeamSide | undefined;
  /** Kickoff at or after it. */
  kickoffFrom?: Date | undefined;
  /** Kickoff before it. */
  kickoffBefore?: Date | undefined;
  /** Only fixtures whose result is known as of `asOf`. */
  settledOnly?: boolean | undefined;
  prices?: { column: GridColumn; window: PriceWindow }[] | undefined;
};

export type GridPage = {
  /** Only prices and results whose availableAt is before it are shown. */
  asOf: Date;
  filter: GridFilter;
  cursor?: GridCursor | undefined;
  limit: number;
};

/** Reads grid rows newest kickoff first, then by ID descending. */
export interface MatchGridReader {
  list(page: GridPage): Promise<GridRow[]>;
}

/** One page of the grid and whether more follow; asks for one row more than the page holds. */
export async function listMatchGrid(
  deps: { reader: MatchGridReader },
  page: GridPage,
): Promise<{ rows: GridRow[]; more: boolean }> {
  const rows = await deps.reader.list({ ...page, limit: page.limit + 1 });
  return { rows: rows.slice(0, page.limit), more: rows.length > page.limit };
}

/** A settled grid row: its result and how each column's outcome settled on it. */
export type SettledGridRow = Omit<GridRow, "result"> & {
  result: Score;
  outcomes: Record<GridColumn, Settlement>;
};

export type MatchSearch = Omit<GridPage, "filter"> & {
  filter: Omit<GridFilter, "prices" | "settledOnly">;
  /** The value typed into each filtered odds column. */
  odds: Partial<Record<GridColumn, string>>;
};

export type MatchSearchResult =
  | { ok: true; rows: SettledGridRow[]; more: boolean }
  | { ok: false; invalidOdds: GridColumn[] };

/**
 * One page of settled matches, those whose result is known as of `asOf`, with how each outcome
 * settled. Refuses odds filter values that are not valid odds.
 */
export async function searchMatches(
  deps: { reader: MatchGridReader },
  search: MatchSearch,
): Promise<MatchSearchResult> {
  const odds = oddsFilters(search.odds);
  if (!odds.ok) return { ok: false, invalidOdds: odds.invalid };
  const { rows, more } = await listMatchGrid(deps, {
    ...search,
    filter: { ...search.filter, prices: odds.prices, settledOnly: true },
  });
  return {
    ok: true,
    more,
    rows: rows.map(({ result, ...row }) => {
      // The reader returns only fixtures with a result as of asOf, read in the same statement.
      if (!result) throw new Error(`Fixture ${row.id} has no result as of the page's moment`);
      return { ...row, result, outcomes: gridOutcomes(result) };
    }),
  };
}
