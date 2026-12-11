import { createRoute } from "@hono/zod-openapi";
import {
  API_ERROR_CODES,
  type ApiError,
  type Feature,
  filterAppliedSchema,
} from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  createOpenApiRoutes,
  errorResponse,
  jsonContent,
  onRefusal,
  refusalResponse,
} from "../../../platform/http/index.ts";
import { asMiddleware, type Permission } from "../../access/index.ts";
import { type applyFilter, FilterAppliedRefusal } from "../application/filter-applied.ts";

const PATH = "/api/baza/filter-applied";
const MAX_BODY_BYTES = 4 * 1024;
const tooLarge: ApiError = {
  code: API_ERROR_CODES.PAYLOAD_TOO_LARGE,
  message: "Request body too large",
};
const badFilter = onRefusal(FilterAppliedRefusal, {
  futureAsOf: { status: 400, code: API_ERROR_CODES.BAD_REQUEST },
});

type Deps = {
  gates: readonly MiddlewareHandler[];
  sameOriginJson: MiddlewareHandler;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  requireEntitlement: (feature: Feature) => MiddlewareHandler;
  apply: (
    account: Parameters<typeof applyFilter>[1],
    filter: Parameters<typeof applyFilter>[2],
  ) => Promise<void>;
};

export function createFilterAppliedRoutes(deps: Deps) {
  const app = createOpenApiRoutes();
  app.use(
    PATH,
    ...deps.gates.map(asMiddleware),
    asMiddleware(deps.sameOriginJson),
    asMiddleware(bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json(tooLarge, 413) })),
  );
  return app.openapi(
    createRoute({
      method: "post",
      path: PATH,
      summary: "Apply a Baza filter and signal successful use",
      middleware: [deps.requirePermission("data.read"), deps.requireEntitlement("data")] as const,
      request: { body: { required: true, content: jsonContent(filterAppliedSchema) } },
      responses: {
        204: { description: "The filtered read succeeded, including with no matching rows" },
        400: errorResponse("Invalid filter, no filters given or an asOf later than now"),
        401: errorResponse("No session"),
        403: errorResponse("Wrong origin, missing permission or ended access"),
        404: errorResponse("Beta overview, accounts or match grid is off"),
        413: errorResponse("Body larger than 4 KiB"),
        415: errorResponse("Body is not JSON"),
        500: errorResponse("Filtered read failed"),
      },
    }),
    async (c) => {
      try {
        await deps.apply(c.get("user"), c.req.valid("json"));
        return c.body(null, 204);
      } catch (error) {
        return refusalResponse(c, error, badFilter);
      }
    },
  );
}
