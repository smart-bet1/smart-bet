import { matchGridColumns, type SavedFilterState } from "@smart-bet/contracts";
import { calendarDayAt, startOfDay } from "./time-zone.ts";

// Links into База from outside its feature. База's URL names its filters as the API does, except
// the kickoff range: calendar days in the user's zone, `to` the last day shown, included. Its page
// reads them back to instants (features/baza/view.ts, apiQueryOf), and passes a value that is not
// a day on to the API as it is.

export const BAZA_PATH = "/baza";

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

const KEYS = ["championshipId", "teamId", "side", "from", "to", ...matchGridColumns] as const;

/** База's URL that shows a saved filter's matches, the kickoff range in the user's zone. */
export function bazaLinkOf(filters: StoredFilters, timeZone: string): string {
  const params = new URLSearchParams();
  for (const key of KEYS) {
    const value = filters[key];
    if (value === undefined) continue;
    params.set(key, key === "from" || key === "to" ? kickoffBoundOf(value, key, timeZone) : value);
  }
  const query = params.toString();
  return query === "" ? BAZA_PATH : `${BAZA_PATH}?${query}`;
}
