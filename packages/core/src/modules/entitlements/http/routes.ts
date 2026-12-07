import type { EntitlementsResponse } from "@smart-bet/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import { asMiddleware, type Permission, type SessionUser } from "../../access/index.ts";
import { noEntitlement } from "./policy.ts";

export type EntitlementRoutesDeps = {
  /** Hides every route of the module while the `accounts` flag is off. */
  flagGate: MiddlewareHandler;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  entitlementsOf: (user: SessionUser) => Promise<EntitlementsResponse["features"]>;
};

export function createEntitlementRoutes({
  flagGate,
  requirePermission,
  entitlementsOf,
}: EntitlementRoutesDeps) {
  const app = new Hono();
  app.use("/api/me/*", asMiddleware(flagGate));

  // The web app asks this to show a user whose access ended why nothing opens, so it must answer
  // them too: it serves no feature.
  app.get("/api/me/entitlements", requirePermission("account.read"), noEntitlement(), async (c) => {
    const body: EntitlementsResponse = { features: await entitlementsOf(c.get("user")) };
    return c.json(body);
  });

  return app;
}
