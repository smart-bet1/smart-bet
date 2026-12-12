import {
  type DatePeriod,
  type FilterAppliedInput,
  filterAppliedSchema,
  isDatePeriod,
  isOddsFilterValue,
  type MatchGridColumn,
  type MatchGridPage,
  type MatchGridRow,
  type MatchSummary,
  matchGridColumns,
  SAVED_FILTER_STATE_VERSION,
  type SavedFilterState,
} from "@smart-bet/contracts";
import type { DataGridCellTone, DataGridFilterValues } from "@smart-bet/ui";
import { calendarDate, startOfDay } from "../../lib/time-zone.ts";
import { type PeriodDays, periodDays, periodToday } from "./period.ts";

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
  "period",
  ...matchGridColumns,
] as const;
/** Which outcome's equity curve the page draws: the page's own choice, never sent to the API. */
export const CHART_KEY = "chart";
/** The page of the search: the API's cursor for the next page, or `before` for the previous. */
const PAGE_KEYS = ["cursor", "before"] as const;
const SEARCH_KEYS = [...PAGE_KEYS, ...FILTER_KEYS, CHART_KEY] as const;
type SearchKey = (typeof SEARCH_KEYS)[number];

/**
 * The page's URL query: the API's filters, except that `to` is the last kickoff day shown,
 * included, as the date filter reads, and that a rolling `period` can stand in for `from` and
 * `to`; all optional.
 */
export type BazaSearch = Partial<Record<SearchKey, string>>;

const isGridColumn = (field: string): field is MatchGridColumn =>
  (matchGridColumns as readonly string[]).includes(field);

/** The grid's kickoff column; its filter is the date range `from`–`to`. */
export const KICKOFF_COLUMN = "kickoff";

/**
 * The search in the page's query: its own keys only, with single, non-empty values. A period is
 * kept only if it is one the page knows and no `from` or `to` is given: a range wins.
 */
export function bazaSearchFrom(
  params: Readonly<Record<string, string | string[] | undefined>>,
): BazaSearch {
  const search: BazaSearch = {};
  for (const key of SEARCH_KEYS) {
    const value = params[key];
    if (typeof value === "string" && value.trim() !== "") search[key] = value.trim();
  }
  if (!isDatePeriod(search.period) || search.from !== undefined || search.to !== undefined)
    delete search.period;
  return search;
}

/** The search's period, if it names one. */
const periodOf = (search: BazaSearch): DatePeriod | undefined =>
  isDatePeriod(search.period) ? search.period : undefined;

/**
 * The days the search's period covers when read at `now`, in the user's zone: through the day of
 * the page's moment (periodToday). Null without a period.
 */
export function periodDaysOf(search: BazaSearch, timeZone: string, now: number): PeriodDays | null {
  const period = periodOf(search);
  return period === undefined ? null : periodDays(period, periodToday(search, timeZone, now));
}

/**
 * The search as the API is asked it: its period replaced by the days it covers when read at
 * `now`. The page's URL, its links and a saved filter keep the period itself.
 */
export function resolvedSearchOf(search: BazaSearch, timeZone: string, now: number): BazaSearch {
  const { period: _period, ...rest } = search;
  const days = periodDaysOf(search, timeZone, now);
  return days === null ? rest : { ...rest, ...days };
}

/** The search with a period in place of its kickoff range, from the first page. */
export function withPeriod(search: BazaSearch, period: DatePeriod): BazaSearch {
  const { from: _from, to: _to, ...rest } = filtersOf(search);
  return { ...rest, period };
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
 * after `to` (excluded). A value that is not a date goes as typed, for the API to refuse. A
 * period is not the API's: resolve it first (resolvedSearchOf).
 */
export function apiQueryOf(search: BazaSearch, timeZone: string): Record<string, string> {
  const { from, to, period: _period, [CHART_KEY]: _chart, ...rest } = search;
  const query: Record<string, string> = { ...rest };
  if (from !== undefined) query.from = startOfDay(from, timeZone) ?? from;
  if (to !== undefined)
    query.to = calendarDate(to) === null ? to : (startOfDay(nextDay(to), timeZone) ?? to);
  return query;
}

/** The query of GET /api/matches/summary: the grid's filters without its page. */
export function summaryQueryOf(search: BazaSearch, timeZone: string): Record<string, string> {
  const { cursor: _next, before: _previous, ...query } = apiQueryOf(search, timeZone);
  return query;
}

/**
 * The state a saved filter keeps for the search: the summary's filters, days as instants in the
 * user's zone, without the asOf moment, the page or the chart, so it replays as of any moment. A
 * period is kept as it is, so the filter covers the days up to the day it is opened.
 */
export function savedFilterStateOf(search: BazaSearch, timeZone: string): SavedFilterState {
  const { asOf: _moment, ...filters } = summaryQueryOf(search, timeZone);
  const period = periodOf(search);
  return {
    version: SAVED_FILTER_STATE_VERSION,
    filters: period === undefined ? filters : { ...filters, period },
  };
}

function effectiveFilters(
  search: BazaSearch,
  timeZone: string,
  now: number,
): FilterAppliedInput | null {
  const { asOf: _moment, ...applied } = summaryQueryOf(
    resolvedSearchOf(search, timeZone, now),
    timeZone,
  );
  const parsed = filterAppliedSchema.safeParse(applied);
  if (!parsed.success) return null;
  const { championshipId, teamId, side, from, to } = parsed.data;
  const filters: FilterAppliedInput = {};
  if (championshipId !== undefined) filters.championshipId = championshipId.toLowerCase();
  if (teamId !== undefined) filters.teamId = teamId.toLowerCase();
  if (side !== undefined && side !== "either") filters.side = side;
  if (from !== undefined) filters.from = from.toISOString();
  if (to !== undefined) filters.to = to.toISOString();
  for (const column of matchGridColumns) {
    const value = parsed.data[column];
    if (value === undefined) continue;
    // The contract validates and normalizes the separator. Remove only insignificant zeros;
    // never convert odds to a floating-point number.
    const [whole = "", fraction = ""] = value.split(".");
    const units = whole.replace(/^0+/, "");
    const decimals = fraction.replace(/0+$/, "");
    filters[column] = decimals === "" ? units : `${units}.${decimals}`;
  }
  return Object.keys(filters).length === 0 ? null : filters;
}

/**
 * The changed effective filters, independent of page, chart and data moment; a period counts as
 * the days it covers on the day of `now`, the page's moment.
 */
export function appliedFilterChange(
  current: BazaSearch,
  next: BazaSearch,
  timeZone: string,
  now: number,
): FilterAppliedInput | null {
  const filters = effectiveFilters(next, timeZone, now);
  if (
    filters === null ||
    JSON.stringify(filters) === JSON.stringify(effectiveFilters(current, timeZone, now))
  )
    return null;
  return filters;
}

/**
 * The search the summary is asked with: read as of the moment the grid's page shows, so the two
 * agree, first page or later.
 */
export function summarySearchOf(search: BazaSearch, pageAsOf: string): BazaSearch {
  return { ...search, asOf: pageAsOf };
}

/** The search without its page: what a filter change or a page link keeps. */
export function filtersOf(search: BazaSearch): Omit<BazaSearch, (typeof PAGE_KEYS)[number]> {
  const { cursor: _next, before: _previous, ...filters } = search;
  return filters;
}

/** Whether the URL names a page other than the first one of its search. */
export const isLaterPage = (search: BazaSearch): boolean =>
  PAGE_KEYS.some((key) => search[key] !== undefined);

/** Where the pager's links lead; null for a link not offered. */
export type PageLinks = Record<"first" | "previous" | "next", BazaSearch | null>;

/**
 * The pager's links around the page shown: previous and next where the API says rows lie, and
 * the first page from any later one, keeping its data moment. A later page that was refused
 * or shows nothing still leads back.
 */
export function pageLinksOf(
  search: BazaSearch,
  page: Pick<MatchGridPage, "asOf" | "rows" | "nextCursor" | "prevCursor" | "pageInfo"> | null,
): PageLinks {
  const filters = filtersOf(search);
  const hasRows = page !== null && page.rows.length > 0;
  const onFirst = hasRows && page.prevCursor === null && page.pageInfo?.currentPage !== null;
  const firstPage = page ? { ...filters, asOf: page.asOf } : filters;
  return {
    first: isLaterPage(search) && !onFirst ? firstPage : null,
    previous: page?.prevCursor ? { ...filters, before: page.prevCursor } : null,
    next: page?.nextCursor ? { ...filters, cursor: page.nextCursor } : null,
  };
}

const samePage = (one: BazaSearch, other: BazaSearch): boolean =>
  PAGE_KEYS.every((key) => one[key] === other[key]);

/** The search apart from its page and moment: what stays the same across its pages. */
function searchOf(search: BazaSearch): string {
  const { asOf: _moment, ...rest } = filtersOf(search);
  return bazaHref(rest);
}

/**
 * Whether only the page changed: the same filters and chart on another page. The moment is not
 * compared: later pages carry it in their cursor, the first page in the URL or not at all.
 */
export const turnsPage = (from: BazaSearch, to: BazaSearch): boolean =>
  !samePage(from, to) && searchOf(from) === searchOf(to);

/**
 * The grid's filter row as the search sets it: odds by column, kickoff as a date range; for a
 * period, the days it covers (periodDaysOf), so the user sees which days are shown.
 */
export function gridFiltersOf(
  search: BazaSearch,
  period: PeriodDays | null = null,
): DataGridFilterValues {
  const values: Record<string, DataGridFilterValues[string]> = {};
  for (const column of matchGridColumns) {
    const value = search[column];
    if (value !== undefined) values[column] = value;
  }
  if (period !== null) values[KICKOFF_COLUMN] = { ...period };
  else if (search.from !== undefined || search.to !== undefined)
    values[KICKOFF_COLUMN] = { from: search.from ?? "", to: search.to ?? "" };
  return values;
}

/**
 * The search with the grid's filter row replaced, from the first page. A period stays while the
 * row still shows its days; once the user edits them, the typed range replaces it.
 */
export function withGridFilters(
  search: BazaSearch,
  grid: DataGridFilterValues,
  period: PeriodDays | null = null,
): BazaSearch {
  const next: BazaSearch = {};
  for (const key of ["asOf", "championshipId", "teamId", "side", CHART_KEY] as const) {
    if (search[key] !== undefined) next[key] = search[key];
  }
  const kickoff = grid[KICKOFF_COLUMN];
  const keepsPeriod =
    period !== null &&
    typeof kickoff === "object" &&
    kickoff.from === period.from &&
    kickoff.to === period.to;
  if (keepsPeriod && search.period !== undefined) next.period = search.period;
  else if (typeof kickoff === "object") {
    if (kickoff.from !== "") next.from = kickoff.from;
    if (kickoff.to !== "") next.to = kickoff.to;
  }
  return { ...next, ...oddsToSend(search, grid) };
}

/**
 * The filter row once the period's days moved, e.g. the page learnt the user's zone or passed
 * midnight with the URL unchanged: a row still showing the old days shows the new ones, so the
 * next send keeps the period. A row whose days the user edited stays as typed.
 */
export function withPeriodDaysMoved(
  row: DataGridFilterValues,
  before: PeriodDays | null,
  after: PeriodDays | null,
): DataGridFilterValues {
  const kickoff = row[KICKOFF_COLUMN];
  if (
    before === null ||
    after === null ||
    typeof kickoff !== "object" ||
    kickoff.from !== before.from ||
    kickoff.to !== before.to ||
    (before.from === after.from && before.to === after.to)
  )
    return row;
  return { ...row, [KICKOFF_COLUMN]: { ...after } };
}

/** The filter row's odds by column; odds the API would refuse keep the last value sent. */
function oddsToSend(search: BazaSearch, grid: DataGridFilterValues): BazaSearch {
  const odds: BazaSearch = {};
  for (const column of matchGridColumns) {
    const value = grid[column];
    if (typeof value !== "string" || value.trim() === "") continue;
    // Not sent, so the last search's rows, summary and names stay on the page.
    const sent = readableOdds(value) ? value.trim() : search[column];
    if (sent !== undefined) odds[column] = sent;
  }
  return odds;
}

/** Whether typed odds are a value the API takes; it reads a comma as the decimal point. */
const readableOdds = (value: string): boolean => isOddsFilterValue(value.trim().replace(",", "."));

/**
 * The filter row after a click on an odds cell. The cell's price, without trailing zeros, goes
 * into its column's filter; a click on the price already there removes that filter instead. The
 * other filters stay. The row is then sent like typed odds.
 */
export function withOddsPicked(
  grid: DataGridFilterValues,
  column: MatchGridColumn,
  price: string,
): DataGridFilterValues {
  const next: Record<string, DataGridFilterValues[string]> = { ...grid };
  if (isOddsPicked(grid, column, price)) delete next[column];
  else next[column] = withoutTrailingZeros(price);
  return next;
}

/** Whether a column's filter holds this price, compared as decimal strings: `2,1` = `2.1000`. */
export function isOddsPicked(
  grid: DataGridFilterValues,
  column: MatchGridColumn,
  price: string,
): boolean {
  const value = grid[column];
  return typeof value === "string" && sameDecimal(value, price);
}

/** As strings, so no digit is lost to floating point; a comma is the decimal point, as typed. */
const sameDecimal = (a: string, b: string): boolean => {
  const canonical = (value: string) =>
    withoutTrailingZeros(value.trim().replace(",", ".")).replace(/^0+(?=\d)/, "");
  const left = canonical(a);
  return /^\d+(?:\.\d+)?$/.test(left) && left === canonical(b);
};

/** `2.1000` → `2.1`, `2.0000` → `2`: as a string, so no digit is lost to floating point. */
export function withoutTrailingZeros(price: string): string {
  if (!price.includes(".")) return price;
  return price.replace(/0+$/, "").replace(/\.$/, "");
}

/** The odds columns of the filter row whose typed value the API would refuse. */
export function unreadableOddsOf(grid: DataGridFilterValues): Record<string, "odds"> {
  const columns: Record<string, "odds"> = {};
  for (const column of matchGridColumns) {
    const value = grid[column];
    if (typeof value === "string" && value.trim() !== "" && !readableOdds(value))
      columns[column] = "odds";
  }
  return columns;
}

/**
 * The filter row as the URL sets it, keeping the odds typed in `row` that the API would refuse:
 * they were not sent, so the URL lacks them, and the field still says why.
 */
export function withUnreadableOdds(
  fromUrl: DataGridFilterValues,
  row: DataGridFilterValues,
): DataGridFilterValues {
  const kept: Record<string, DataGridFilterValues[string]> = { ...fromUrl };
  for (const column of Object.keys(unreadableOddsOf(row))) {
    const typed = row[column];
    if (typed !== undefined) kept[column] = typed;
  }
  return kept;
}

const VIEW_FILTERS = ["championshipId", "teamId", "side"] as const;
/** The keys the grid's filter row sets. */
const FILTER_ROW_KEYS = ["from", "to", "period", ...matchGridColumns] as const;

/**
 * Whether the grid shows another view, which opens scrolled to its start: another championship,
 * team or side, or another page. Typing in the filter row is not one, though it starts again
 * from the first page: the field typed in must stay in sight.
 */
export function opensNewView(from: BazaSearch, to: BazaSearch): boolean {
  if (VIEW_FILTERS.some((key) => from[key] !== to[key])) return true;
  const sameFilterRow = FILTER_ROW_KEYS.every((key) => from[key] === to[key]);
  return !samePage(from, to) && sameFilterRow;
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

/** Championship and team names by kind and id, as rows have shown them. */
export type KnownNames = ReadonlyMap<string, string>;

const nameKey = (kind: "championship" | "team", id: string) => `${kind}:${id}`;

/**
 * The names known with those the rows show; the same map when they show none new. The filters'
 * labels read names from it, so a search with no rows, or a refused one, still names them.
 */
export function withNamesOf(known: KnownNames, rows: readonly MatchGridRow[]): KnownNames {
  let names: Map<string, string> | null = null;
  const add = (key: string, name: string) => {
    if ((names ?? known).get(key) === name) return;
    names ??= new Map(known);
    names.set(key, name);
  };
  for (const row of rows) {
    add(nameKey("championship", row.championship.id), row.championship.name);
    add(nameKey("team", row.home.id), row.home.name);
    add(nameKey("team", row.away.id), row.away.name);
  }
  return names ?? known;
}

/** The name of the filtered championship or team; null if no row has shown it. */
export function nameOf(
  known: KnownNames,
  kind: "championship" | "team",
  id: string,
): string | null {
  return known.get(nameKey(kind, id)) ?? null;
}

/**
 * The tone of an odds cell: green when its outcome won. A cell without a price is not a bet, so
 * it is never green, though the API settles every outcome.
 */
export function oddsToneOf(
  row: MatchGridRow,
  column: MatchGridColumn,
): DataGridCellTone | undefined {
  const price = row.odds[column];
  return price !== null && price !== undefined && row.outcomes[column] === "win"
    ? "win"
    : undefined;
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
