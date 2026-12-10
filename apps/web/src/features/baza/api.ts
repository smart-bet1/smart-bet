import { type MatchGridPage, matchGridPageSchema } from "@smart-bet/contracts";
import type { MatchGridClient } from "@smart-bet/core";
import { type ApiRequest, apiHeaders } from "@smart-bet/web-platform";
import { apiClient, apiReadInit } from "@smart-bet/web-platform/server";
import { apiQueryOf, type BazaSearch } from "./view.ts";

// Server side: the База page's one call, GET /api/matches, with the browser's cookie and address.

export type Deps = {
  apiUrl: string;
  request: ApiRequest;
  fetch?: typeof fetch;
};

/** Message keys under "Baza.errors" in messages/ru.json, apart from refused fields. */
export type BazaErrorKey = "signedOut" | "forbidden" | "unavailable" | "unexpected";

export type SearchResult =
  | { ok: true; page: MatchGridPage }
  /** The API refused these query fields (its 400 details), e.g. ["home", "to"]. */
  | { ok: false; error: "invalid"; fields: string[] }
  | { ok: false; error: BazaErrorKey };

const failed = (error: BazaErrorKey): SearchResult => ({ ok: false, error });

/** The query fields a 400 answer names in its details; empty when it names none. */
export function refusedFields(body: unknown): string[] {
  if (typeof body !== "object" || body === null || !("details" in body)) return [];
  const { details } = body;
  return typeof details === "object" && details !== null ? Object.keys(details) : [];
}

/** GET /api/matches: one page, newest kickoff first, as the search says. */
export async function searchMatches(search: BazaSearch, deps: Deps): Promise<SearchResult> {
  const call = "GET /api/matches";
  const { requestId } = deps.request;
  if (!deps.request.cookie) return failed("signedOut");
  const headers = apiHeaders(deps.request, "read");
  if (!headers) {
    console.error(`${call} not sent: no client address (requestId ${requestId})`);
    return failed("unavailable");
  }
  try {
    const res = await apiClient<MatchGridClient>(deps.apiUrl, deps.fetch).api.matches.$get(
      { query: apiQueryOf(search) },
      { headers, init: apiReadInit() },
    );
    // Widened: the contract declares its statuses, but an undeclared 500 can come too.
    const status: number = res.status;
    if (status === 200) {
      const parsed = matchGridPageSchema.safeParse(await res.json().catch(() => null));
      if (parsed.success) return { ok: true, page: parsed.data };
      console.error(`${call} answered another shape (requestId ${requestId})`);
      return failed("unexpected");
    }
    if (status === 400) {
      const fields = refusedFields(await res.json().catch(() => null));
      return { ok: false, error: "invalid", fields: fields.length > 0 ? fields : ["link"] };
    }
    if (status === 401) return failed("signedOut");
    if (status === 403) return failed("forbidden");
    // 404: the matchGrid flag was turned off after the page checked it.
    console.error(`${call} answered ${status} (requestId ${requestId})`);
    return failed(status === 404 || status >= 500 ? "unavailable" : "unexpected");
  } catch (error) {
    console.error(`${call} failed (requestId ${requestId})`, error);
    return failed("unavailable");
  }
}
