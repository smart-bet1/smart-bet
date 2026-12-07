import type { ApiError, Feature } from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import { hasPermission, type RoutePolicy, roles, type SessionUser } from "../../access/index.ts";
import type { Decision } from "../domain/entitlement.ts";

// A route that a user whose access can end may call declares, right after its permission, the
// feature it serves (requireEntitlement) or that it serves none (noEntitlement). The declaration
// is attached to the middleware, so the route-policy test reads it from the app's route table.

export type RouteEntitlement = { kind: "feature"; feature: Feature } | { kind: "none" };

const ENTITLEMENT = Symbol("routeEntitlement");

type Tagged = MiddlewareHandler & { [ENTITLEMENT]: RouteEntitlement };

const tag = (handler: MiddlewareHandler, entitlement: RouteEntitlement): Tagged =>
  Object.assign(handler, { [ENTITLEMENT]: entitlement });

/** The entitlement a route handler declares, if any. */
export const routeEntitlement = (handler: unknown): RouteEntitlement | undefined =>
  typeof handler === "function" && ENTITLEMENT in handler
    ? (handler as Tagged)[ENTITLEMENT]
    : undefined;

/**
 * Whether a route with this policy must declare an entitlement: some role whose access can end
 * holds its permission. Admin-only routes need none, since an admin's access never ends.
 */
export const needsEntitlement = (policy: RoutePolicy | undefined): boolean =>
  policy?.kind === "permission" &&
  roles.some(
    (role) => hasPermission(role, policy.permission) && !hasPermission(role, "access.permanent"),
  );

export const ACCESS_EXPIRED: ApiError = {
  code: "ACCESS_EXPIRED",
  message: "Your access has ended",
};

const unauthenticated: ApiError = { code: "UNAUTHORIZED", message: "Sign in first" };

export type CheckEntitlement = (user: SessionUser, feature: Feature) => Promise<Decision>;

/**
 * Builds the middleware that lets a request through only while the signed-in user may use
 * `feature`. It reads the user set by requirePermission, which the route declares before it.
 */
export const createRequireEntitlement =
  (check: CheckEntitlement) =>
  (feature: Feature): MiddlewareHandler =>
    tag(
      async (c, next) => {
        // Undefined when no permission middleware ran first; the route-policy test forbids that.
        const user: SessionUser | undefined = c.get("user");
        if (!user) return c.json(unauthenticated, 401);
        if (!(await check(user, feature)).ok) return c.json(ACCESS_EXPIRED, 403);
        await next();
      },
      { kind: "feature", feature },
    );

/**
 * Declares that a route serves no feature, so a user whose access has ended may still call it
 * (e.g. to learn that it ended). Never use it on a route that returns product data.
 */
export const noEntitlement = (): MiddlewareHandler =>
  tag(async (_c, next) => next(), { kind: "none" });
