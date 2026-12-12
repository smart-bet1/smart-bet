import {
  type FilterAppliedInput,
  type MatchGridPage,
  type MatchSummary,
  matchGridPageSchema,
  matchSummarySchema,
  savedFilterCreateSchema,
  savedFilterSchema,
} from "@smart-bet/contracts";
import type { FilterAppliedClient, MatchGridClient, SavedFiltersClient } from "@smart-bet/core";
import { type ApiCallDeps, apiCalls, apiClient } from "@smart-bet/web-platform/server";
import {
  type BazaErrorKey,
  bazaErrorKey,
  type SaveFilterErrorKey,
  saveFilterErrorKey,
} from "./errors.ts";
import { apiQueryOf, type BazaSearch, savedFilterStateOf, summaryQueryOf } from "./view.ts";

// Server side: the База page's calls, GET /api/matches and its summary, with the browser's cookie
// and address.

export type Deps = ApiCallDeps & {
  /** The user's IANA zone, in which the search's days are read. */
  timeZone: string;
};

export type SearchResult =
  | { ok: true; page: MatchGridPage }
  /** The API refused these query fields (its 400 details), e.g. ["home", "to"]. */
  | { ok: false; error: "invalid"; fields: string[] }
  | { ok: false; error: BazaErrorKey };

const { refusal, calling, readBody } = apiCalls(bazaErrorKey);

/** The query fields a 400 answer names in its details; empty when it names none. */
export function refusedFields(body: unknown): string[] {
  if (typeof body !== "object" || body === null || !("details" in body)) return [];
  const { details } = body;
  return typeof details === "object" && details !== null ? Object.keys(details) : [];
}

// A refusal of named fields is an answer the page shows by its filters, not a failed call.
type Answered = { ok: true; page: MatchGridPage } | { ok: true; refused: string[] };

/** GET /api/matches: one page, newest kickoff first, as the search says. */
export async function searchMatches(search: BazaSearch, deps: Deps): Promise<SearchResult> {
  const call = "GET /api/matches";
  const { requestId } = deps.request;
  const result = await calling(call, deps.request, "read", async (options) => {
    const res = await apiClient<MatchGridClient>(deps.apiUrl, deps.fetch).api.matches.$get(
      { query: apiQueryOf(search, deps.timeZone) },
      options,
    );
    // Values are sent as typed: a 400 names the fields the API refused, shown by their filters.
    if (res.status === 400) {
      const fields = refusedFields(await res.json().catch(() => null));
      return { ok: true, refused: fields.length > 0 ? fields : ["link"] } satisfies Answered;
    }
    if (res.status !== 200) return refusal(res, call, requestId);
    const body = await readBody(res, matchGridPageSchema, call, requestId);
    return body.ok ? ({ ok: true, page: body.data } satisfies Answered) : body;
  });
  if (!result.ok) return result;
  if ("page" in result) return { ok: true, page: result.page };
  return { ok: false, error: "invalid", fields: result.refused };
}

export type SummaryResult =
  | { ok: true; summary: MatchSummary }
  /** The API refused the filters; the grid's own call says which. */
  | { ok: false; error: "invalid" }
  | { ok: false; error: BazaErrorKey };

/** GET /api/matches/summary: flat-stake results over every match the grid's filters match. */
export async function summarizeMatches(search: BazaSearch, deps: Deps): Promise<SummaryResult> {
  const call = "GET /api/matches/summary";
  const { requestId } = deps.request;
  const result = await calling(call, deps.request, "read", async (options) => {
    const res = await apiClient<MatchGridClient>(deps.apiUrl, deps.fetch).api.matches.summary.$get(
      { query: summaryQueryOf(search, deps.timeZone) },
      options,
    );
    // Refused filters are the grid's to show, by its own call; the summary only stays empty.
    if (res.status === 400) return { ok: true, refused: true } as const;
    if (res.status !== 200) return refusal(res, call, requestId);
    const body = await readBody(res, matchSummarySchema, call, requestId);
    return body.ok ? { ok: true, summary: body.data } : body;
  });
  if (!result.ok) return result;
  if ("summary" in result) return { ok: true, summary: result.summary };
  return { ok: false, error: "invalid" };
}

/** Confirms an explicit application independently of the page GET and its summary. */
export async function confirmFilterApplied(
  filters: FilterAppliedInput,
  deps: ApiCallDeps,
): Promise<boolean> {
  const call = "POST /api/baza/filter-applied";
  const result = await calling(call, deps.request, "write", async (options) => {
    try {
      const res = await apiClient<FilterAppliedClient>(deps.apiUrl, deps.fetch).api.baza[
        "filter-applied"
      ].$post({ json: filters }, options);
      return res.status === 204 ? ({ ok: true } as const) : { ok: false, error: "unavailable" };
    } catch {
      // The transport error and response body are unnecessary for this background signal.
      return { ok: false, error: "unavailable" };
    }
  });
  return result.ok;
}

export type SaveResult = { ok: true; id: string } | { ok: false; error: SaveFilterErrorKey };

const saving = apiCalls(saveFilterErrorKey);

/** POST /api/saved-filters: the search's filters under a name, for the signed-in user. */
export async function saveFilter(
  input: { name: string; search: BazaSearch },
  deps: Deps,
): Promise<SaveResult> {
  const body = savedFilterCreateSchema.safeParse({
    name: input.name,
    mode: "corridor",
    state: savedFilterStateOf(input.search, deps.timeZone),
  });
  if (!body.success) return saving.failed("invalid");
  const call = "POST /api/saved-filters";
  const { requestId } = deps.request;
  return saving.calling(call, deps.request, "write", async (options): Promise<SaveResult> => {
    const res = await apiClient<SavedFiltersClient>(deps.apiUrl, deps.fetch).api[
      "saved-filters"
    ].$post({ json: body.data }, options);
    if (res.status !== 201) return saving.refusal(res, call, requestId);
    const saved = await saving.readBody(res, savedFilterSchema, call, requestId);
    return saved.ok ? { ok: true, id: saved.data.id } : saved;
  });
}
