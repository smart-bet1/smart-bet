import { createRoute } from "@hono/zod-openapi";
import { type BetaOverview, betaOverviewSchema } from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import { createOpenApiRoutes, errorResponse, jsonContent } from "../../../platform/http/index.ts";
import { asMiddleware, type Permission } from "../../access/index.ts";

const PATH = "/api/admin/beta-overview";

type RoutesDeps = {
  gates: readonly MiddlewareHandler[];
  requirePermission: (permission: Permission) => MiddlewareHandler;
  read: () => Promise<BetaOverview>;
};

export function createBetaOverviewRoutes({ gates, requirePermission, read }: RoutesDeps) {
  const app = createOpenApiRoutes();
  app.use(PATH, ...gates.map(asMiddleware));
  return app.openapi(
    createRoute({
      method: "get",
      path: PATH,
      summary: "Read operational metrics for the closed beta",
      middleware: [requirePermission("admin.access")] as const,
      responses: {
        200: { description: "Independent beta metrics", content: jsonContent(betaOverviewSchema) },
        401: errorResponse("No session"),
        403: errorResponse("Not an admin"),
        404: errorResponse("Beta overview or accounts are off"),
      },
    }),
    async (c) => c.json(await read(), 200),
  );
}
