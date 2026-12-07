import { createRoute } from "@hono/zod-openapi";
import { type EntitlementsResponse, entitlementsSchema } from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import { createOpenApiRoutes, errorResponse, jsonContent } from "../../../platform/http/index.ts";
import { asMiddleware, type Permission, type SessionUser } from "../../access/index.ts";
import { noEntitlement } from "./policy.ts";

const PREFIX = "/api/me/*";

export type EntitlementRoutesDeps = {
  /** Hides every route of the module while the `accounts` flag is off. */
  flagGate: MiddlewareHandler;
  /** Refuses cookie-authenticated writes from another origin or not as JSON. */
  sameOriginJson: MiddlewareHandler;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  entitlementsOf: (user: SessionUser) => Promise<EntitlementsResponse["features"]>;
};

const entitlementsRoute = (requirePermission: EntitlementRoutesDeps["requirePermission"]) =>
  createRoute({
    method: "get",
    path: "/api/me/entitlements",
    summary: "Which features the signed-in user may use now",
    // Web asks this to show a user whose access ended why nothing opens, so it must answer them
    // too: it serves no feature.
    middleware: [requirePermission("account.read"), noEntitlement()] as const,
    responses: {
      200: { description: "The user's features", content: jsonContent(entitlementsSchema) },
      401: errorResponse("No session"),
      403: errorResponse("Missing permission"),
      404: errorResponse("Accounts are off"),
    },
  });

// The value openapi() returns carries the route types for the Hono client (ADR-003, "API
// Conventions").
export const createEntitlementRoutes = ({
  flagGate,
  sameOriginJson,
  requirePermission,
  entitlementsOf,
}: EntitlementRoutesDeps) => {
  const app = createOpenApiRoutes();
  app.use(PREFIX, asMiddleware(flagGate), asMiddleware(sameOriginJson));
  return app.openapi(entitlementsRoute(requirePermission), async (c) =>
    c.json({ features: await entitlementsOf(c.get("user")) }, 200),
  );
};
