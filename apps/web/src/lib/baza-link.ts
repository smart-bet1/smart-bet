import {
  type MatchGridColumn,
  matchGridColumns,
  type SavedFilterState,
} from "@smart-bet/contracts";
import { BAZA_PATH } from "./paths.ts";
import { calendarDayAt, startOfDay } from "./time-zone.ts";

// Links into База from outside its feature. База's URL names its filters as the API does, except
// the kickoff range: calendar days in the user's zone, `to` the last day shown, included. Its page
// reads them back to instants (features/baza/view.ts, apiQueryOf), and passes a value that is not
// a day on to the API as it is. A rolling period goes as its name; the page resolves it.

/** Filters as a saved filter keeps them: the kickoff range as UTC instants, `to` excluded. */
export type StoredFilters = SavedFilterState["filters"];

const isStartOfDay = (instant: number, timeZone: string): boolean => {
  const start = startOfDay(calendarDayAt(instant, timeZone), timeZone);
  return start !== null && Date.parse(start) === instant;
};

/**
 * A stored kickoff bound as База's URL takes it: the day it starts (`from`) or the last day before
 * it (`to`) when it falls on the start of a day in the zone; otherwise the instant itself, so the
 * link still selects exactly the stored matches, e.g. a filter saved in another zone.
 */
export function kickoffBoundOf(instant: string, bound: "from" | "to", timeZone: string): string {
  const ms = Date.parse(instant);
  if (Number.isNaN(ms) || !isStartOfDay(ms, timeZone)) return instant;
  return calendarDayAt(bound === "from" ? ms : ms - 1, timeZone);
}

// Every filter a saved filter keeps: a filter added to the contract and not
// here fails to type-check, so no link silently drops one.
const LINK_KEYS = {
  championshipId: true,
  teamId: true,
  side: true,
  from: true,
  to: true,
  period: true,
  ...(Object.fromEntries(matchGridColumns.map((column) => [column, true])) as Record<
    MatchGridColumn,
    true
  >),
} satisfies Record<keyof StoredFilters, true>;

/** The filters a База link carries, in its order. */
export const BAZA_LINK_KEYS = Object.keys(LINK_KEYS) as (keyof StoredFilters)[];

/** База's URL that shows a saved filter's matches, the kickoff range in the user's zone. */
export function bazaLinkOf(filters: StoredFilters, timeZone: string): string {
  const params = new URLSearchParams();
  for (const key of BAZA_LINK_KEYS) {
    const value = filters[key];
    if (value === undefined) continue;
    params.set(key, key === "from" || key === "to" ? kickoffBoundOf(value, key, timeZone) : value);
  }
  const query = params.toString();
  return query === "" ? BAZA_PATH : `${BAZA_PATH}?${query}`;
}
