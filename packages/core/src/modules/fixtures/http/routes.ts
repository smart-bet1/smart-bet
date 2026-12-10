import { createRoute } from "@hono/zod-openapi";
import {
  type ApiError,
  type Feature,
  MATCH_GRID_PAGE_DEFAULT,
  type MatchGridColumn,
  type MatchGridRow,
  matchGridColumns,
  matchGridCursor,
  matchGridPageSchema,
  matchGridQuerySchema,
} from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import { createOpenApiRoutes, errorResponse, jsonContent } from "../../../platform/http/index.ts";
import { asMiddleware, type Permission } from "../../access/index.ts";
import type { MatchSearch, SettledGridRow } from "../application/match-grid.ts";

const PATH = "/api/matches";

export type MatchRoutesDeps = {
  /** Hides the route while the `matchGrid` flag is off. */
  flagGate: MiddlewareHandler;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  /** From the entitlements module. */
  requireEntitlement: (feature: Feature) => MiddlewareHandler;
  search: (search: MatchSearch) => Promise<{ rows: SettledGridRow[]; more: boolean }>;
  /** The default asOf, and the latest one accepted. */
  now: () => Date;
  /** Configuration's small-sample threshold, returned with every page. */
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
        "Invalid cursor, limit, filter or odds value; an asOf other than the cursor's, or later " +
          "than now",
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
const futureAsOf = (field: "asOf" | "cursor"): ApiError => ({
  code: "BAD_REQUEST",
  message: "Invalid request query",
  details: { [field]: ["expected a moment no later than now"] },
});

export const createMatchRoutes = (deps: MatchRoutesDeps) => {
  const app = createOpenApiRoutes();
  app.use(PATH, asMiddleware(deps.flagGate));
  return app.openapi(searchRoute(deps), async (c) => {
    const query = c.req.valid("query");
    const { cursor, limit = MATCH_GRID_PAGE_DEFAULT } = query;
    // A next page is read as of its first page's moment, whatever the clock says now.
    const now = deps.now();
    const asOf = cursor?.asOf ?? query.asOf ?? now;
    if (asOf > now) return c.json(futureAsOf(cursor ? "cursor" : "asOf"), 400);
    const odds: Partial<Record<MatchGridColumn, string>> = {};
    for (const column of matchGridColumns) {
      const value = query[column];
      if (value !== undefined) odds[column] = value;
    }
    const found = await deps.search({
      asOf,
      cursor: cursor && { kickoffAt: cursor.kickoffAt, id: cursor.id },
      limit,
      odds,
      filter: {
        championshipId: query.championshipId,
        teamId: query.teamId,
        side: query.side,
        kickoffFrom: query.from,
        kickoffBefore: query.to,
      },
    });
    const rows = found.rows.map(rowBody);
    const last = rows.at(-1);
    return c.json(
      {
        asOf: asOf.toISOString(),
        smallSampleThreshold: deps.smallSampleThreshold,
        rows,
        nextCursor: found.more && last ? matchGridCursor(asOf.toISOString(), last) : null,
      },
      200,
    );
  });
};
