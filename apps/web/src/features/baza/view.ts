import { type MatchGridColumn, type MatchGridRow, matchGridColumns } from "@smart-bet/contracts";
import type { DataGridFilterValues } from "@smart-bet/ui";
import { startOfDay } from "../../i18n/time-zone.ts";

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
  ...matchGridColumns,
] as const;
const SEARCH_KEYS = ["cursor", ...FILTER_KEYS] as const;
type SearchKey = (typeof SEARCH_KEYS)[number];

/**
 * The page's URL query: the API's filters, except that `to` is the last kickoff day shown,
 * included, as the date filter reads; all optional.
 */
export type BazaSearch = Partial<Record<SearchKey, string>>;

/** The grid's kickoff column; its filter is the date range `from`–`to`. */
export const KICKOFF_COLUMN = "kickoff";

/** The search in the page's query: single, non-empty values only. */
export function bazaSearchFrom(
  params: Readonly<Record<string, string | string[] | undefined>>,
): BazaSearch {
  const search: BazaSearch = {};
  for (const key of SEARCH_KEYS) {
    const value = params[key];
    if (typeof value === "string" && value.trim() !== "") search[key] = value.trim();
  }
  return search;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The day after a calendar date `YYYY-MM-DD`; anything else as it is, for the API to refuse. */
export function nextDay(date: string): string {
  const match = DATE.exec(date);
  if (match === null) return date;
  const [, year, month, day] = match.map(Number);
  const parsed = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1));
  // An impossible date such as 2026-02-30 is passed on as typed, not rolled over.
  if (parsed.toISOString().slice(0, 10) !== date) return date;
  parsed.setUTCDate(parsed.getUTCDate() + 1);
  return parsed.toISOString().slice(0, 10);
}

/**
 * The query of GET /api/matches: the search as typed, except its days. The URL keeps calendar
 * days; the API gets instants in the user's zone: the start of `from` and the start of the day
 * after `to` (excluded). A value that is not a date goes as typed, for the API to refuse.
 */
export function apiQueryOf(search: BazaSearch, timeZone: string): Record<string, string> {
  const { from, to, ...rest } = search;
  const query: Record<string, string> = { ...rest };
  if (from !== undefined) query.from = startOfDay(from, timeZone) ?? from;
  if (to !== undefined) query.to = startOfDay(nextDay(to), timeZone) ?? to;
  return query;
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
  for (const key of ["asOf", "championshipId", "teamId", "side"] as const) {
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

const isGridColumn = (field: string): field is MatchGridColumn =>
  (matchGridColumns as readonly string[]).includes(field);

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
