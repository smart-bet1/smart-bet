import {
  DEFAULT_TWIN_MARKETS,
  type MatchGridColumn,
  type MatchGridRow,
  type MatchSummary,
  matchGridColumns,
  SAVED_FILTER_STATE_VERSION,
  type SavedFilterState,
} from "@smart-bet/contracts";
import type { DataGridFilterValues } from "@smart-bet/ui";
import { calendarDate, startOfDay } from "../../lib/time-zone.ts";

// What the База page keeps in its URL and sends to GET /api/matches, apart from how it is drawn.
// Pure, so every rule is unit-tested. Values travel as typed: the API validates them and says
// which one it refused.

export const BAZA_PATH = "/baza";

const FILTER_KEYS = [
  "asOf",
  "championshipId",
  "teamId",
  "side",
  "from",
  "to",
  "mode",
  "markets",
  ...matchGridColumns,
] as const;
/** Which outcome's equity curve the page draws: the page's own choice, never sent to the API. */
export const CHART_KEY = "chart";
const SEARCH_KEYS = ["cursor", ...FILTER_KEYS, CHART_KEY] as const;
type SearchKey = (typeof SEARCH_KEYS)[number];

/**
 * The page's URL query: the API's filters, except that `to` is the last kickoff day shown,
 * included, as the date filter reads; all optional.
 */
export type BazaSearch = Partial<Record<SearchKey, string>>;

const isGridColumn = (field: string): field is MatchGridColumn =>
  (matchGridColumns as readonly string[]).includes(field);

/** The grid's kickoff column; its filter is the date range `from`–`to`. */
export const KICKOFF_COLUMN = "kickoff";

/**
 * The search in the page's query: single, non-empty values only. `mode` is kept only as `twins`,
 * with its `markets`; a twins search keeps odds on its chosen markets only, as the API takes it.
 */
export function bazaSearchFrom(
  params: Readonly<Record<string, string | string[] | undefined>>,
): BazaSearch {
  const search: BazaSearch = {};
  for (const key of SEARCH_KEYS) {
    const value = params[key];
    if (typeof value === "string" && value.trim() !== "") search[key] = value.trim();
  }
  if (search.mode !== "twins") {
    delete search.mode;
    delete search.markets;
    return search;
  }
  return withoutOtherOdds(search, twinMarketsOf(search));
}

/** How the odds values select matches (GLOSSARY, "Odds filter", "Exact twins"). */
export type SearchMode = "corridor" | "twins";

export const modeOf = (search: BazaSearch): SearchMode =>
  search.mode === "twins" ? "twins" : "corridor";

/**
 * The markets a twins search compares: those the URL names, as written, else 1X2. A name that is
 * not a grid column is kept, for the API to refuse.
 */
export function twinMarketsOf(search: BazaSearch): readonly string[] {
  if (search.markets === undefined) return DEFAULT_TWIN_MARKETS;
  return search.markets.split(",").map((market) => market.trim());
}

/** The chosen markets of a twins search that have no odds value yet; empty for a corridor. */
export function missingTwinValuesOf(search: BazaSearch): MatchGridColumn[] {
  if (modeOf(search) !== "twins") return [];
  return twinMarketsOf(search).filter(
    (market): market is MatchGridColumn => isGridColumn(market) && search[market] === undefined,
  );
}

/** The search without odds values outside the markets. */
function withoutOtherOdds(search: BazaSearch, markets: readonly string[]): BazaSearch {
  const next = { ...search };
  for (const column of matchGridColumns) if (!markets.includes(column)) delete next[column];
  return next;
}

/** The columns whose odds values a switch to a twins search (1X2) drops. */
export function droppedBySwitchOf(search: BazaSearch): MatchGridColumn[] {
  return matchGridColumns.filter(
    (column) =>
      search[column] !== undefined && !(DEFAULT_TWIN_MARKETS as readonly string[]).includes(column),
  );
}

/**
 * The columns whose odds a twins link carried outside its markets: `bazaSearchFrom` drops them,
 * as the API refuses them, and the page says so.
 */
export function droppedFromLinkOf(
  params: Readonly<Record<string, string | string[] | undefined>>,
): MatchGridColumn[] {
  const read = bazaSearchFrom(params);
  if (modeOf(read) !== "twins") return [];
  const raw = bazaSearchFrom({ ...params, mode: undefined });
  return matchGridColumns.filter(
    (column) => raw[column] !== undefined && read[column] === undefined,
  );
}

/**
 * The search in another mode, from the first page. Championship, team, days, the chart and the
 * odds both modes take are kept; a twins search drops values outside its markets (1X2).
 */
export function withMode(search: BazaSearch, mode: SearchMode): BazaSearch {
  const { mode: _mode, markets: _markets, ...rest } = filtersOf(search);
  if (mode === "corridor") return rest;
  return withoutOtherOdds({ ...rest, mode: "twins" }, DEFAULT_TWIN_MARKETS);
}

/** The twins search on other markets, from the first page; 1X2 is left out of the URL. */
export function withTwinMarkets(search: BazaSearch, markets: readonly string[]): BazaSearch {
  const next: BazaSearch = { ...filtersOf(search), mode: "twins" };
  if (sameMarkets(markets, DEFAULT_TWIN_MARKETS)) delete next.markets;
  else next.markets = markets.join(",");
  return withoutOtherOdds(next, markets);
}

const sameMarkets = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((market) => b.includes(market));

/**
 * A price as a twins value: cut to the thousandth, the precision twins compare at (GLOSSARY,
 * "Exact twins"), without trailing zeros, e.g. "2.1005" → "2.1". Cut as text, never rounded.
 */
export function twinValueOf(price: string): string {
  const [whole = "", fraction = ""] = price.split(".");
  const cut = fraction.slice(0, 3).replace(/0+$/, "");
  return cut === "" ? whole : `${whole}.${cut}`;
}

/**
 * The search for a match's twins: its shown prices on the chosen markets (the search's own in
 * twins mode, else 1X2), from the first page, the other filters kept. Null when the match has no
 * price on a chosen market, as it then has no twins.
 */
export function withTwinsOf(search: BazaSearch, row: MatchGridRow): BazaSearch | null {
  const markets = modeOf(search) === "twins" ? twinMarketsOf(search) : DEFAULT_TWIN_MARKETS;
  const next = withoutOtherOdds({ ...filtersOf(search), mode: "twins" }, []);
  for (const market of markets) {
    const price = isGridColumn(market) ? row.odds[market] : undefined;
    if (price === null || price === undefined) return null;
    next[market as MatchGridColumn] = twinValueOf(price);
  }
  return next;
}

/** The day after a calendar date `YYYY-MM-DD`; anything else as it is, for the API to refuse. */
export function nextDay(date: string): string {
  const midnightUtc = calendarDate(date);
  // An impossible date such as 2026-02-30 is passed on as typed, not rolled over.
  if (midnightUtc === null) return date;
  return new Date(midnightUtc + 24 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * The query of GET /api/matches: the search as typed, except its days. The URL keeps calendar
 * days; the API gets instants in the user's zone: the start of `from` and the start of the day
 * after `to` (excluded). A value that is not a date goes as typed, for the API to refuse.
 */
export function apiQueryOf(search: BazaSearch, timeZone: string): Record<string, string> {
  const { from, to, [CHART_KEY]: _chart, ...rest } = search;
  const query: Record<string, string> = { ...rest };
  // A twins search still missing values lists the matches by the other filters, so one can be
  // picked as the twins' model; the page says which values are missing.
  if (missingTwinValuesOf(search).length > 0) {
    delete query.mode;
    delete query.markets;
    for (const column of matchGridColumns) delete query[column];
  }
  if (from !== undefined) query.from = startOfDay(from, timeZone) ?? from;
  if (to !== undefined)
    query.to = calendarDate(to) === null ? to : (startOfDay(nextDay(to), timeZone) ?? to);
  return query;
}

/** The query of GET /api/matches/summary: the grid's filters without its page. */
export function summaryQueryOf(search: BazaSearch, timeZone: string): Record<string, string> {
  const { cursor: _page, ...query } = apiQueryOf(search, timeZone);
  return query;
}

/**
 * The state a saved filter keeps for the search: the summary's filters, days as instants in the
 * user's zone, without the asOf moment, the page or the chart, so it replays as of any moment.
 * Saved filters keep corridor searches only; `saveFilter` refuses a twins search.
 */
export function savedFilterStateOf(search: BazaSearch, timeZone: string): SavedFilterState {
  const { asOf: _moment, ...filters } = summaryQueryOf(search, timeZone);
  return { version: SAVED_FILTER_STATE_VERSION, filters };
}

/**
 * The search the summary is asked with: read as of the moment the grid's page shows, so the two
 * agree, first page or later.
 */
export function summarySearchOf(search: BazaSearch, pageAsOf: string): BazaSearch {
  return { ...search, asOf: pageAsOf };
}

/** The search without its page: what a filter change or a page link keeps. */
export function filtersOf(search: BazaSearch): Omit<BazaSearch, "cursor"> {
  const { cursor: _page, ...filters } = search;
  return filters;
}

/** The grid's filter row as the search sets it: odds by column, kickoff as a date range. */
export function gridFiltersOf(search: BazaSearch): DataGridFilterValues {
  const values: Record<string, DataGridFilterValues[string]> = {};
  for (const column of matchGridColumns) {
    const value = search[column];
    if (value !== undefined) values[column] = value;
  }
  if (search.from !== undefined || search.to !== undefined)
    values[KICKOFF_COLUMN] = { from: search.from ?? "", to: search.to ?? "" };
  return values;
}

/** The search with the grid's filter row replaced, from the first page. */
export function withGridFilters(search: BazaSearch, grid: DataGridFilterValues): BazaSearch {
  const next: BazaSearch = {};
  for (const key of [
    "asOf",
    "championshipId",
    "teamId",
    "side",
    "mode",
    "markets",
    CHART_KEY,
  ] as const) {
    if (search[key] !== undefined) next[key] = search[key];
  }
  const kickoff = grid[KICKOFF_COLUMN];
  if (typeof kickoff === "object") {
    if (kickoff.from !== "") next.from = kickoff.from;
    if (kickoff.to !== "") next.to = kickoff.to;
  }
  for (const column of matchGridColumns) {
    const value = grid[column];
    if (typeof value === "string" && value.trim() !== "") next[column] = value.trim();
  }
  return next;
}

/** The search with its other filters changed (undefined drops one), from the first page. */
export function withFilters(
  search: BazaSearch,
  change: Partial<Record<"championshipId" | "teamId" | "side", string | undefined>>,
): BazaSearch {
  const next: BazaSearch = { ...filtersOf(search) };
  // A side belongs to its team: another team, or none, starts from either side.
  if ("teamId" in change && change.teamId !== search.teamId && !("side" in change))
    delete next.side;
  for (const [key, value] of Object.entries(change) as [keyof typeof change, string][]) {
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  if (next.teamId === undefined) delete next.side;
  return next;
}

/** The page's URL for a search, its keys in a fixed order so equal searches give equal URLs. */
export function bazaHref(search: BazaSearch): string {
  const params = new URLSearchParams();
  for (const key of SEARCH_KEYS) {
    const value = search[key];
    if (value !== undefined) params.set(key, value);
  }
  const query = params.toString();
  return query === "" ? BAZA_PATH : `${BAZA_PATH}?${query}`;
}

/** Where a refused query field is shown: under a grid column, or by a filter above the grid. */
export type FieldPlace =
  | { kind: "column"; column: MatchGridColumn | typeof KICKOFF_COLUMN }
  | { kind: "championship" | "team" | "link" };

export function placeOf(field: string): FieldPlace {
  if (isGridColumn(field)) return { kind: "column", column: field };
  if (field === "from" || field === "to") return { kind: "column", column: KICKOFF_COLUMN };
  if (field === "championshipId") return { kind: "championship" };
  if (field === "teamId" || field === "side") return { kind: "team" };
  // The cursor, asOf or limit: only a hand-edited or stale link has them wrong.
  return { kind: "link" };
}

/** Message keys under "Baza.errors" for the places the API refused, grid columns by id. */
export function refusalsOf(fields: readonly string[]): {
  columns: Record<string, "odds" | "kickoff">;
  others: ("championship" | "team" | "link")[];
} {
  const columns: Record<string, "odds" | "kickoff"> = {};
  const others = new Set<"championship" | "team" | "link">();
  for (const field of fields) {
    const place = placeOf(field);
    if (place.kind === "column")
      columns[place.column] = place.column === KICKOFF_COLUMN ? "kickoff" : "odds";
    else others.add(place.kind);
  }
  return { columns, others: [...others] };
}

/** The result as the grid shows it, e.g. "2:1". */
export const resultOf = (row: MatchGridRow): string =>
  `${row.result.homeGoals}:${row.result.awayGoals}`;

/** The name of the filtered championship or team, from a row that has it; null if none does. */
export function nameOf(
  rows: readonly MatchGridRow[],
  kind: "championship" | "team",
  id: string,
): string | null {
  for (const row of rows) {
    if (kind === "championship" && row.championship.id === id) return row.championship.name;
    if (kind === "team" && row.home.id === id) return row.home.name;
    if (kind === "team" && row.away.id === id) return row.away.name;
  }
  return null;
}

const isGridColumnId = (value: string | undefined): value is MatchGridColumn =>
  value !== undefined && (matchGridColumns as readonly string[]).includes(value);

/** The outcome whose equity curve is drawn: the one in the URL, else the first grid column. */
export function chartOutcomeOf(search: BazaSearch): MatchGridColumn {
  const chosen = search[CHART_KEY];
  return isGridColumnId(chosen) ? chosen : matchGridColumns[0];
}

/** One bet of an equity curve: its number, its match's kickoff and the total profit after it. */
export type EquityPoint = { bet: number; kickoffAt: string; profit: string };

/**
 * An outcome's equity curve with each point's kickoff. Profits stay the API's decimal strings;
 * null if the curve names a match the summary lacks, which the API never sends.
 */
export function equityPointsOf(
  summary: MatchSummary,
  outcome: MatchGridColumn,
): EquityPoint[] | null {
  const { match, profit } = summary.outcomes[outcome].equityCurve;
  if (match.length !== profit.length) return null;
  const points: EquityPoint[] = [];
  for (const [k, index] of match.entries()) {
    const kickoffAt = summary.matches[index]?.kickoffAt;
    const total = profit[k];
    if (kickoffAt === undefined || total === undefined) return null;
    points.push({ bet: k + 1, kickoffAt, profit: total });
  }
  return points;
}

/** The summary's cards: one per grid column, its flat profit over its bets; none on no bets. */
export function summaryCardsOf(
  summary: MatchSummary,
): { column: MatchGridColumn; profit: string | null; bets: number }[] {
  return matchGridColumns.map((column) => {
    const { bets, profit } = summary.outcomes[column];
    // An empty sample has no value (the Rate refuses one), even though the API sums it to 0.
    return { column, profit: bets === 0 ? null : profit, bets };
  });
}
