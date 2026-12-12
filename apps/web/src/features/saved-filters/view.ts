import {
  type DatePeriod,
  type MatchGridColumn,
  matchGridColumns,
  type TeamSide,
} from "@smart-bet/contracts";
import { kickoffBoundOf, type StoredFilters } from "../../lib/baza-link.ts";
import { SAVED_FILTERS_PATH } from "../../lib/paths.ts";

// What the "Мои фильтры" page shows of a saved filter, apart from how it is drawn. Pure, so every
// rule is unit-tested.

/** A kickoff bound as shown: a calendar day in the user's zone, or a moment within one. */
export type KickoffBound = { day: string } | { instant: string };

/** One condition of a saved filter, in the order the page lists them. */
export type Condition =
  | { kind: "odds"; column: MatchGridColumn; value: string }
  | { kind: "championship" }
  | { kind: "team"; side: TeamSide }
  | { kind: "kickoff"; from: KickoffBound | null; to: KickoffBound | null }
  | { kind: "period"; period: DatePeriod };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const boundOf = (instant: string, bound: "from" | "to", timeZone: string): KickoffBound => {
  const shown = kickoffBoundOf(instant, bound, timeZone);
  return DAY.test(shown) ? { day: shown } : { instant: shown };
};

const isSide = (value: string | undefined): value is TeamSide =>
  value === "home" || value === "away" || value === "either";

/**
 * A saved filter's conditions: odds by grid column, then the championship, the team with its
 * side and the kickoff range, its days in the user's zone and `to` the last day included, as
 * База's date filter shows them, or the rolling period in its place, by name: its days depend on
 * the day it is opened. Empty for a filter of every match.
 */
export function conditionsOf(filters: StoredFilters, timeZone: string): Condition[] {
  const conditions: Condition[] = [];
  for (const column of matchGridColumns) {
    const value = filters[column];
    // Saved as the user typed it: "2,1" is shown with a dot, as the decimal it means.
    if (value !== undefined)
      conditions.push({ kind: "odds", column, value: value.replace(",", ".") });
  }
  if (filters.championshipId !== undefined) conditions.push({ kind: "championship" });
  if (filters.teamId !== undefined)
    // Without a side, the team's matches on either side, as База reads it.
    conditions.push({ kind: "team", side: isSide(filters.side) ? filters.side : "either" });
  if (filters.from !== undefined || filters.to !== undefined)
    conditions.push({
      kind: "kickoff",
      from: filters.from === undefined ? null : boundOf(filters.from, "from", timeZone),
      to: filters.to === undefined ? null : boundOf(filters.to, "to", timeZone),
    });
  else if (filters.period !== undefined)
    conditions.push({ kind: "period", period: filters.period });
  return conditions;
}

/** The page heading's id: focus goes there once a deleted filter leaves the list. */
export const SAVED_FILTERS_HEADING_ID = "saved-filters-title";

/** The page's URL for a page of the list: the first one without a cursor. */
export function savedFiltersHref(cursor?: string): string {
  return cursor === undefined
    ? SAVED_FILTERS_PATH
    : `${SAVED_FILTERS_PATH}?${new URLSearchParams({ cursor })}`;
}

/** The page's cursor from its query: one non-empty value, or none. */
export function cursorFrom(params: Readonly<Record<string, string | string[] | undefined>>) {
  const value = params.cursor;
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}
