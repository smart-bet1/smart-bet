import { createRoute } from "@hono/zod-openapi";
import {
  API_ERROR_CODES,
  type ApiError,
  createdAtCursor,
  type Feature,
  SAVED_FILTER_PAGE_DEFAULT,
  type SavedFilter,
  savedFilterCreateSchema,
  savedFilterPageSchema,
  savedFilterQuerySchema,
  savedFilterRenameSchema,
  savedFilterSchema,
} from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { createOpenApiRoutes, errorResponse, jsonContent } from "../../../platform/http/index.ts";
import { asMiddleware, type Permission } from "../../access/index.ts";
import type { SavedFilterCursor, StoredFilter } from "../application/ports.ts";
import { SavedFilterLimitReached } from "../application/saved-filters.ts";

const PATH = "/api/saved-filters";
const ITEM_PATH = `${PATH}/{id}`;

/** Room for a full filter state and the longest name, in multi-byte characters. */
const MAX_BODY_BYTES = 16 * 1024;

export type SavedFilterRoutesDeps = {
  /** Hide the routes while the `matchGrid` or the `savedFilters` flag is off. */
  flagGates: readonly MiddlewareHandler[];
  /** Refuses cookie-authenticated writes from another origin than web's, or not as JSON. */
  sameOriginJson: MiddlewareHandler;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  /** From the entitlements module. */
  requireEntitlement: (feature: Feature) => MiddlewareHandler;
  save: (input: {
    ownerId: string;
    name: string;
    mode: StoredFilter["mode"];
    state: StoredFilter["state"];
  }) => Promise<StoredFilter>;
  list: (page: {
    ownerId: string;
    cursor?: SavedFilterCursor | undefined;
    limit: number;
  }) => Promise<{ filters: StoredFilter[]; more: boolean }>;
  rename: (input: { ownerId: string; id: string; name: string }) => Promise<StoredFilter | null>;
  remove: (input: { ownerId: string; id: string }) => Promise<boolean>;
};

const guards = {
  401: errorResponse("No session"),
  403: errorResponse(
    "Not permitted, access has ended (ACCESS_EXPIRED), or a write from another origin",
  ),
};

const params = z.object({ id: z.uuid() });

const createFilterRoute = (deps: SavedFilterRoutesDeps) =>
  createRoute({
    method: "post",
    path: PATH,
    summary: "Save the База filters under a name, for the signed-in user",
    // The same policy as the grid the filters are views of.
    middleware: [deps.requirePermission("data.read"), deps.requireEntitlement("data")] as const,
    request: { body: { required: true, content: jsonContent(savedFilterCreateSchema) } },
    responses: {
      201: { description: "The saved filter", content: jsonContent(savedFilterSchema) },
      400: errorResponse("Invalid body, filter, or an unsupported filter state version"),
      ...guards,
      404: errorResponse("Saved filters or the match grid are off"),
      409: errorResponse("The user keeps the most saved filters allowed (SAVED_FILTER_LIMIT)"),
      413: errorResponse("Body larger than 16 KiB"),
      415: errorResponse("Body is not JSON"),
    },
  });

const listRoute = (deps: SavedFilterRoutesDeps) =>
  createRoute({
    method: "get",
    path: PATH,
    summary: "The signed-in user's saved filters, newest first",
    // The same policy as the grid the filters are views of.
    middleware: [deps.requirePermission("data.read"), deps.requireEntitlement("data")] as const,
    request: { query: savedFilterQuerySchema },
    responses: {
      200: { description: "One page of filters", content: jsonContent(savedFilterPageSchema) },
      400: errorResponse("Invalid cursor or limit"),
      ...guards,
      404: errorResponse("Saved filters or the match grid are off"),
    },
  });

const renameRoute = (deps: SavedFilterRoutesDeps) =>
  createRoute({
    method: "patch",
    path: ITEM_PATH,
    summary: "Rename one of the signed-in user's saved filters",
    // The same policy as the grid the filters are views of.
    middleware: [deps.requirePermission("data.read"), deps.requireEntitlement("data")] as const,
    request: {
      params,
      body: { required: true, content: jsonContent(savedFilterRenameSchema) },
    },
    responses: {
      200: { description: "The renamed filter", content: jsonContent(savedFilterSchema) },
      400: errorResponse("Invalid ID or body"),
      ...guards,
      404: errorResponse(
        "The user has no such filter (SAVED_FILTER_NOT_FOUND), or saved filters or the grid are off",
      ),
      413: errorResponse("Body larger than 16 KiB"),
      415: errorResponse("Body is not JSON"),
    },
  });

const deleteRoute = (deps: SavedFilterRoutesDeps) =>
  createRoute({
    method: "delete",
    path: ITEM_PATH,
    summary: "Delete one of the signed-in user's saved filters",
    // The same policy as the grid the filters are views of.
    middleware: [deps.requirePermission("data.read"), deps.requireEntitlement("data")] as const,
    request: { params },
    responses: {
      204: { description: "Deleted" },
      400: errorResponse("Invalid ID"),
      ...guards,
      404: errorResponse(
        "The user has no such filter (SAVED_FILTER_NOT_FOUND), or saved filters or the grid are off",
      ),
      415: errorResponse("Request is not JSON"),
    },
  });

// Another user's filter is answered as missing, not forbidden: its ID tells nothing.
const notFound: ApiError = {
  code: API_ERROR_CODES.SAVED_FILTER_NOT_FOUND,
  message: "You have no saved filter with this ID",
};

const tooLarge: ApiError = {
  code: API_ERROR_CODES.PAYLOAD_TOO_LARGE,
  message: "Request body too large",
};

const filterBody = (filter: StoredFilter): SavedFilter => ({
  id: filter.id,
  name: filter.name,
  mode: filter.mode,
  state: filter.state,
  createdAt: filter.createdAt.toISOString(),
  updatedAt: filter.updatedAt.toISOString(),
});

export const createSavedFilterRoutes = (deps: SavedFilterRoutesDeps) => {
  const app = createOpenApiRoutes();
  for (const path of [PATH, `${PATH}/*`])
    app.use(
      path,
      ...deps.flagGates.map(asMiddleware),
      asMiddleware(deps.sameOriginJson),
      asMiddleware(bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json(tooLarge, 413) })),
    );
  return app
    .openapi(createFilterRoute(deps), async (c) => {
      try {
        const filter = await deps.save({ ownerId: c.get("user").id, ...c.req.valid("json") });
        return c.json(filterBody(filter), 201);
      } catch (error) {
        if (!(error instanceof SavedFilterLimitReached)) throw error;
        const refused: ApiError = {
          code: API_ERROR_CODES.SAVED_FILTER_LIMIT,
          message: error.message,
          details: { limit: error.limit },
        };
        return c.json(refused, 409);
      }
    })
    .openapi(listRoute(deps), async (c) => {
      const { cursor, limit = SAVED_FILTER_PAGE_DEFAULT } = c.req.valid("query");
      const { filters, more } = await deps.list({ ownerId: c.get("user").id, cursor, limit });
      const rows = filters.map(filterBody);
      const last = rows.at(-1);
      return c.json(
        { filters: rows, nextCursor: more && last ? createdAtCursor(last) : null },
        200,
      );
    })
    .openapi(renameRoute(deps), async (c) => {
      const filter = await deps.rename({
        ownerId: c.get("user").id,
        id: c.req.valid("param").id,
        name: c.req.valid("json").name,
      });
      return filter ? c.json(filterBody(filter), 200) : c.json(notFound, 404);
    })
    .openapi(deleteRoute(deps), async (c) => {
      const deleted = await deps.remove({ ownerId: c.get("user").id, id: c.req.valid("param").id });
      return deleted ? c.body(null, 204) : c.json(notFound, 404);
    });
};
