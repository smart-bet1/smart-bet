import { API_ERROR_CODES, type ApiError } from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import { authorize } from "../application/authorize.ts";
import type { GetSessionUser, SessionUser } from "../application/ports.ts";
import type { Permission } from "../domain/permissions.ts";

// Every route declares who may call it (ADR-003, "Users, Access and Billing", deny by default):
// a permission, or explicitly public. The declaration is attached to the middleware itself, so a
// test can read it from the app's route table and fail on a route that declares neither.

declare module "hono" {
  interface ContextVariableMap {
    /** The signed-in user, set by requirePermission. */
    user: SessionUser;
  }
}

export type RoutePolicy = { kind: "public" } | { kind: "permission"; permission: Permission };

const POLICY = Symbol("routePolicy");

type Tagged = MiddlewareHandler & { [POLICY]: RoutePolicy };

const tag = (handler: MiddlewareHandler, policy: RoutePolicy): Tagged =>
  Object.assign(handler, { [POLICY]: policy });

/** The policy a route handler declares, if any. */
export const routePolicy = (handler: unknown): RoutePolicy | undefined =>
  typeof handler === "function" && POLICY in handler ? (handler as Tagged)[POLICY] : undefined;

const MIDDLEWARE = Symbol("middleware");

/**
 * Marks a handler registered with `use` (method ALL) as middleware, not a route: the route-policy
 * test refuses any other ALL entry without a policy.
 */
export const asMiddleware = (handler: MiddlewareHandler): MiddlewareHandler =>
  Object.assign(handler, { [MIDDLEWARE]: true });

export const isMiddleware = (handler: unknown): boolean =>
  typeof handler === "function" && MIDDLEWARE in handler;

/** Marks a route as callable without a session. */
export const publicRoute = (): MiddlewareHandler =>
  tag(async (_c, next) => next(), { kind: "public" });

export const UNAUTHENTICATED: ApiError = {
  code: API_ERROR_CODES.UNAUTHORIZED,
  message: "Sign in first",
};
const forbidden: ApiError = { code: API_ERROR_CODES.FORBIDDEN, message: "Not allowed" };

/** Builds the middleware that lets a request through only with a session that has `permission`. */
export const createRequirePermission =
  (getSessionUser: GetSessionUser) =>
  (permission: Permission): MiddlewareHandler =>
    tag(
      async (c, next) => {
        const result = authorize(await getSessionUser(c.req.raw.headers), permission);
        if (!result.ok)
          return result.reason === "unauthenticated"
            ? c.json(UNAUTHENTICATED, 401)
            : c.json(forbidden, 403);
        c.set("user", result.user);
        await next();
      },
      { kind: "permission", permission },
    );
