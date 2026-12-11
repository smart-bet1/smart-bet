import { createRoute } from "@hono/zod-openapi";
import type { CorridorSummary } from "@smart-bet/analytics";
import {
  API_ERROR_CODES,
  type ApiError,
  type Feature,
  MATCH_GRID_PAGE_DEFAULT,
  type MatchGridPage,
  type MatchGridRow,
  type MatchSummary,
  matchGridCursor,
  matchGridPageSchema,
  matchGridQuerySchema,
  matchSummaryQuerySchema,
  matchSummarySchema,
} from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import { createOpenApiRoutes, errorResponse, jsonContent } from "../../../platform/http/index.ts";
import { asMiddleware, type Permission } from "../../access/index.ts";
import {
  type MatchFilters,
  type MatchSearch,
  matchFiltersOf,
  type SettledGridRow,
} from "../application/match-grid.ts";
import type { GridColumn } from "../domain/match-grid.ts";

const PATH = "/api/matches";
const SUMMARY_PATH = "/api/matches/summary";

export type MatchRoutesDeps = {
  /** Hides the route while the `matchGrid` flag is off. */
  flagGate: MiddlewareHandler;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  /** From the entitlements module. */
  requireEntitlement: (feature: Feature) => MiddlewareHandler;
  search: (search: MatchSearch) => Promise<{ rows: SettledGridRow[]; more: boolean }>;
  summarize: (filters: MatchFilters) => Promise<CorridorSummary<GridColumn>>;
  /** The default asOf, and the latest one accepted. */
  now: () => Date;
  /** Configuration's small-sample threshold, returned with every page and summary. */
  smallSampleThreshold: number;
};

const searchRoute = (deps: MatchRoutesDeps) =>
  createRoute({
    method: "get",
    path: PATH,
    summary: "Settled matches as of a moment, newest kickoff first, with odds and outcomes",
    middleware: [deps.requirePermission("data.read"), deps.requireEntitlement("data")] as const,
    request: { query: matchGridQuerySchema },
    responses: {
      200: { description: "One page of matches", content: jsonContent(matchGridPageSchema) },
      400: errorResponse(
        "Invalid cursor, before, limit, filter or odds value; cursor with before; a twins " +
          "search without a value for each chosen market or with one for another column; an " +
          "asOf other than the cursor's, or later than now",
      ),
      401: errorResponse("No session"),
      403: errorResponse("Not permitted, or access has ended (ACCESS_EXPIRED)"),
      404: errorResponse("The match grid is off"),
    },
  });

const summaryRoute = (deps: MatchRoutesDeps) =>
  createRoute({
    method: "get",
    path: SUMMARY_PATH,
    summary:
      "Flat-stake profit per odds column over every settled match the search filters match, as " +
      "of a moment",
    middleware: [deps.requirePermission("data.read"), deps.requireEntitlement("data")] as const,
    request: { query: matchSummaryQuerySchema },
    responses: {
      200: { description: "The summary", content: jsonContent(matchSummarySchema) },
      400: errorResponse(
        "Invalid filter or odds value, a twins search without a value for each chosen market " +
          "or with one for another column, or an asOf later than now",
      ),
      401: errorResponse("No session"),
      403: errorResponse("Not permitted, or access has ended (ACCESS_EXPIRED)"),
      404: errorResponse("The match grid is off"),
    },
  });

const rowBody = (row: SettledGridRow): MatchGridRow => ({
  id: row.id,
  kickoffAt: row.kickoffAt.toISOString(),
  championship: row.championship,
  home: row.home,
  away: row.away,
  result: row.result,
  odds: row.odds,
  outcomes: row.outcomes,
});

// The future is not known yet: a later asOf would read records that may still change.
const futureAsOf = (field: "asOf" | "cursor" | "before"): ApiError => ({
  code: API_ERROR_CODES.BAD_REQUEST,
  message: "Invalid request query",
  details: { [field]: ["expected a moment no later than now"] },
});

const summaryBody = (summary: CorridorSummary<GridColumn>, threshold: number): MatchSummary => ({
  asOf: summary.asOf.toISOString(),
  smallSampleThreshold: threshold,
  matchCount: summary.matches.length,
  matches: summary.matches.map(({ id, kickoffAt }) => ({ id, kickoffAt: kickoffAt.toISOString() })),
  outcomes: summary.outcomes,
});

/** The query field that names the page, if it is not the first one. */
function pageField(query: { cursor?: unknown; before?: unknown }): "cursor" | "before" | undefined {
  if (query.cursor) return "cursor";
  if (query.before) return "before";
  return undefined;
}

/**
 * The cursors to the pages around one. `more` looks past the page in the direction read; the
 * other side holds at least the row the query's cursor came from.
 */
function pageCursors(
  asOf: Date,
  rows: MatchGridRow[],
  paged: "cursor" | "before" | undefined,
  more: boolean,
): Pick<MatchGridPage, "nextCursor" | "prevCursor"> {
  const toCursor = (row: MatchGridRow | undefined) =>
    row ? matchGridCursor(asOf.toISOString(), row) : null;
  const nextFollows = paged === "before" || more;
  const prevFollows = paged === "before" ? more : paged === "cursor";
  return {
    nextCursor: nextFollows ? toCursor(rows.at(-1)) : null,
    prevCursor: prevFollows ? toCursor(rows[0]) : null,
  };
}

export const createMatchRoutes = (deps: MatchRoutesDeps) => {
  const app = createOpenApiRoutes();
  app.use(PATH, asMiddleware(deps.flagGate));
  app.use(SUMMARY_PATH, asMiddleware(deps.flagGate));
  return app
    .openapi(searchRoute(deps), async (c) => {
      const query = c.req.valid("query");
      const { cursor, before, limit = MATCH_GRID_PAGE_DEFAULT } = query;
      // Another page is read as of its first page's moment, whatever the clock says now.
      const now = deps.now();
      const paged = pageField(query);
      const asOf = (cursor ?? before)?.asOf ?? query.asOf ?? now;
      if (asOf > now) return c.json(futureAsOf(paged ?? "asOf"), 400);
      const found = await deps.search({
        ...matchFiltersOf(query, asOf),
        cursor: cursor && { kickoffAt: cursor.kickoffAt, id: cursor.id },
        before: before && { kickoffAt: before.kickoffAt, id: before.id },
        limit,
      });
      const rows = found.rows.map(rowBody);
      return c.json(
        {
          asOf: asOf.toISOString(),
          smallSampleThreshold: deps.smallSampleThreshold,
          rows,
          ...pageCursors(asOf, rows, paged, found.more),
        },
        200,
      );
    })
    .openapi(summaryRoute(deps), async (c) => {
      const query = c.req.valid("query");
      const now = deps.now();
      const asOf = query.asOf ?? now;
      if (asOf > now) return c.json(futureAsOf("asOf"), 400);
      const summary = await deps.summarize(matchFiltersOf(query, asOf));
      return c.json(summaryBody(summary, deps.smallSampleThreshold), 200);
    });
};
