import type { EntitlementsResponse } from "@smart-bet/contracts";
import { Hono, type MiddlewareHandler } from "hono";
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

// Chained, so the typed Hono client can infer the route (ADR-003, "API Conventions").
export const createEntitlementRoutes = ({
  flagGate,
  sameOriginJson,
  requirePermission,
  entitlementsOf,
}: EntitlementRoutesDeps) =>
  new Hono()
    .use(PREFIX, asMiddleware(flagGate), asMiddleware(sameOriginJson))
    // Web asks this to show a user whose access ended why nothing opens, so it must answer them
    // too: it serves no feature.
    .get("/api/me/entitlements", requirePermission("account.read"), noEntitlement(), async (c) => {
      const body: EntitlementsResponse = { features: await entitlementsOf(c.get("user")) };
      return c.json(body, 200);
    });
