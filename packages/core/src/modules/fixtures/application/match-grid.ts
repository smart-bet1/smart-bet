import {
  type CorridorSummary,
  type Score,
  type Settlement,
  summarizeCorridor,
} from "@smart-bet/analytics";
import {
  type MatchSummaryQuery,
  matchGridColumns,
  type TeamSide,
  twinMarketsOf,
} from "@smart-bet/contracts";
import {
  GRID_COLUMNS,
  type GridColumn,
  type GridCursor,
  type GridRow,
  gridOutcomes,
  oddsFilters,
  type PriceWindow,
} from "../domain/match-grid.ts";
import { twinFilters } from "../domain/twins.ts";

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

/** Which fixtures, and as of when. */
export type GridScope = {
  /** Only prices and results whose availableAt is before it are shown. */
  asOf: Date;
  filter: GridFilter;
};

export type GridPage = GridScope & {
  /** The rows after it: the next page. */
  cursor?: GridCursor | undefined;
  /** The `limit` rows newer than it, the nearest ones: the previous page. Never with `cursor`. */
  before?: GridCursor | undefined;
  limit: number;
};

/** A grid row without names: what a summary over many fixtures needs. */
export type GridRecord = Pick<GridRow, "id" | "kickoffAt" | "result" | "odds">;

export interface MatchGridReader {
  /**
   * Grid rows newest kickoff first, then by ID descending. With `before`, the `limit` rows
   * nearest before it, still in that order.
   */
  list(page: GridPage): Promise<GridRow[]>;
  /** Every fixture the filter matches, in no set order, with what the grid would show. */
  listAll(scope: GridScope): Promise<GridRecord[]>;
  /** How many fixtures the filter matches: the same selection as `listAll`. */
  count(scope: GridScope): Promise<number>;
}

/** Whether rows lie on either side of a page: newer ones before it, older ones after it. */
export type PageSides = { newer: boolean; older: boolean };

/**
 * One page of the grid and which sides of it hold more rows. Asks for one row more than the page
 * holds, on the side it reads towards; the other side holds the row its cursor came from, unless
 * a stale or edited cursor names a row the filters no longer match.
 */
export async function listMatchGrid(
  deps: { reader: MatchGridReader },
  page: GridPage,
): Promise<{ rows: GridRow[] } & PageSides> {
  const rows = await deps.reader.list({ ...page, limit: page.limit + 1 });
  const more = rows.length > page.limit;
  // Read backwards, the extra row is the one furthest from `before`: the newest, first.
  if (page.before) return { rows: more ? rows.slice(1) : rows, newer: more, older: true };
  return { rows: rows.slice(0, page.limit), newer: page.cursor !== undefined, older: more };
}

/** A settled grid row: its result and how each column's outcome settled on it. */
export type SettledGridRow = Omit<GridRow, "result"> & {
  result: Score;
  outcomes: Record<GridColumn, Settlement>;
};

/** The search filters as the API takes them, without paging. */
export type MatchFilters = {
  asOf: Date;
  filter: Omit<GridFilter, "prices" | "settledOnly">;
  /** The value typed into each filtered odds column. */
  odds: Partial<Record<GridColumn, string>>;
  /**
   * The markets of a twins search: the odds values then select the exact twins on them
   * (GLOSSARY, "Exact twins"), not a corridor. Undefined for a corridor search.
   */
  twins?: readonly GridColumn[] | undefined;
};

export type MatchSearch = MatchFilters & Pick<GridPage, "cursor" | "before" | "limit">;

/** Translate the parsed API fields once for each entry point into the match grid. */
export function matchFiltersOf(query: MatchSummaryQuery, asOf: Date): MatchFilters {
  const odds: MatchFilters["odds"] = {};
  for (const column of matchGridColumns) {
    const value = query[column];
    if (value !== undefined) odds[column] = value;
  }
  return {
    asOf,
    odds,
    twins: twinMarketsOf(query),
    filter: {
      championshipId: query.championshipId,
      teamId: query.teamId,
      side: query.side,
      kickoffFrom: query.from,
      kickoffBefore: query.to,
    },
  };
}

/** The grid scope of settled matches the filters select. */
const settledScope = ({ asOf, filter, odds, twins }: MatchFilters): GridScope => ({
  asOf,
  filter: {
    ...filter,
    prices: twins ? twinFilters(odds, twins) : oddsFilters(odds),
    settledOnly: true,
  },
});

// The reader returns only fixtures with a result as of asOf, read in the same statement.
function knownResult(row: { id: string; result: Score | null }): Score {
  if (!row.result) throw new Error(`Fixture ${row.id} has no result as of the read's moment`);
  return row.result;
}

/**
 * One page of settled matches, those whose result is known as of `asOf`, with how each outcome
 * settled. The odds values are valid odds already (contracts' query schema checks them).
 */
export async function searchMatches(
  deps: { reader: MatchGridReader },
  search: MatchSearch,
): Promise<{ rows: SettledGridRow[] } & PageSides> {
  const { rows, ...sides } = await listMatchGrid(deps, {
    ...settledScope(search),
    cursor: search.cursor,
    before: search.before,
    limit: search.limit,
  });
  return {
    ...sides,
    rows: rows.map((row) => {
      const result = knownResult(row);
      return { ...row, result, outcomes: gridOutcomes(result) };
    }),
  };
}

/**
 * Flat-stake results per grid column over every settled match the filters select as of `asOf`
 * (not one page), each column's outcome staked wherever the match shows a price for it. The
 * shown price of a settled match is its last pre-match price, since every price's availableAt is
 * at most the kickoff (docs/adr/011-odds-collector-ingestion.md, "When a record counts as known");
 * importing in-play odds must revisit this.
 */
export async function summarizeMatches(
  deps: { reader: MatchGridReader; smallSampleThreshold: number },
  filters: MatchFilters,
): Promise<CorridorSummary<GridColumn>> {
  const rows = await deps.reader.listAll(settledScope(filters));
  return summarizeCorridor({
    asOf: filters.asOf,
    outcomes: GRID_COLUMNS,
    matches: rows.map((row) => ({
      id: row.id,
      kickoffAt: row.kickoffAt,
      score: knownResult(row),
      prices: row.odds,
    })),
    smallSampleThreshold: deps.smallSampleThreshold,
  });
}

/** A twins count: the odds of each chosen market, and the other filters of a search. */
export type TwinCount = {
  asOf: Date;
  /** The chosen markets; each needs a value in `odds`, and no other column may have one. */
  markets: readonly GridColumn[];
  odds: Partial<Record<GridColumn, string>>;
  filter?: MatchFilters["filter"] | undefined;
};

/**
 * How many settled matches are exact twins of the given odds as of `asOf` (GLOSSARY, "Exact
 * twins"): the twins search's selection, counted in the database. Rejects with a TypeError on an
 * invalid value or market set, as twinFilters does, and on an asOf later than `now`: the search
 * refuses it too, since records known later may still change.
 */
export async function countTwinMatches(
  deps: { reader: MatchGridReader; now: () => Date },
  { asOf, markets, odds, filter = {} }: TwinCount,
): Promise<number> {
  if (asOf > deps.now()) throw new TypeError("A twins count cannot be read as of the future");
  return deps.reader.count(settledScope({ asOf, odds, filter, twins: markets }));
}
