import { createRoute } from "@hono/zod-openapi";
import {
  type AccessChangeResponse,
  API_ERROR_CODES,
  type ApiError,
  type ApiErrorCode,
  accessChangeRequestSchema,
  accessChangeResponseSchema,
  type EntitlementsResponse,
  entitlementsSchema,
  USERS_PAGE_DEFAULT,
  type UsersPage,
  usersCursor,
  usersPageSchema,
  usersQuerySchema,
} from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import { z } from "zod";
import { createOpenApiRoutes, errorResponse, jsonContent } from "../../../platform/http/index.ts";
import {
  type AccountCursor,
  asMiddleware,
  type Permission,
  type SessionUser,
} from "../../access/index.ts";
import {
  type AccessChangeProblem,
  AccessChangeRefused,
  type UserListing,
} from "../application/entitlements.ts";
import type { AccessChange } from "../domain/entitlement.ts";
import { noEntitlement } from "./policy.ts";

export type EntitlementRoutesDeps = {
  /** Hides every route of the module while the `accounts` flag is off. */
  flagGate: MiddlewareHandler;
  /** Refuses cookie-authenticated writes from another origin than web's, or not as JSON. */
  sameOriginJson: MiddlewareHandler;
  /** The same for /api/admin/*, which only the admin origin may write to. */
  adminSameOriginJson: MiddlewareHandler;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  entitlementsOf: (user: SessionUser) => Promise<EntitlementsResponse["features"]>;
  listUsers: (page: {
    cursor?: AccountCursor | undefined;
    limit: number;
  }) => Promise<{ users: UserListing[]; more: boolean }>;
  changeAccess: (input: {
    userId: string;
    change: AccessChange;
    actorId: string;
  }) => Promise<{ userId: string; accessUntil: Date }>;
};

type RequirePermission = EntitlementRoutesDeps["requirePermission"];

const entitlementsRoute = (requirePermission: RequirePermission) =>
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

const usersRoute = (requirePermission: RequirePermission) =>
  createRoute({
    method: "get",
    path: "/api/admin/users",
    summary: "Accounts and pending invites, newest first, with their access status",
    middleware: [requirePermission("users.read")] as const,
    request: { query: usersQuerySchema },
    responses: {
      200: { description: "One page of users", content: jsonContent(usersPageSchema) },
      400: errorResponse("Invalid cursor or limit"),
      401: errorResponse("No session"),
      403: errorResponse("Not an admin"),
      404: errorResponse("Accounts are off"),
    },
  });

const accessRoute = (requirePermission: RequirePermission) =>
  createRoute({
    method: "post",
    path: "/api/admin/users/{id}/access",
    summary: "Give a user's access a new last day (UTC), or end it now",
    middleware: [requirePermission("users.manageAccess")] as const,
    request: {
      params: z.object({ id: z.string().min(1).max(100) }),
      body: { required: true, content: jsonContent(accessChangeRequestSchema) },
    },
    responses: {
      200: { description: "Access changed", content: jsonContent(accessChangeResponseSchema) },
      400: errorResponse(
        "Invalid body (BAD_REQUEST) or a day that has passed (ACCESS_UNTIL_INVALID)",
      ),
      401: errorResponse("No session"),
      403: errorResponse("Missing permission, or a write from another origin"),
      404: errorResponse("No such account (USER_NOT_FOUND), or accounts are off"),
      409: errorResponse(
        "Access never ends for this role (ACCESS_PERMANENT), has already ended " +
          "(ACCESS_ALREADY_ENDED), or changed at the same time (ACCESS_CHANGE_CONFLICT)",
      ),
      415: errorResponse("Body is not JSON"),
    },
  });

const accessRefusals: Record<AccessChangeProblem, { status: 400 | 404 | 409; code: ApiErrorCode }> =
  {
    noAccount: { status: 404, code: API_ERROR_CODES.USER_NOT_FOUND },
    inPast: { status: 400, code: API_ERROR_CODES.ACCESS_UNTIL_INVALID },
    permanent: { status: 409, code: API_ERROR_CODES.ACCESS_PERMANENT },
    alreadyEnded: { status: 409, code: API_ERROR_CODES.ACCESS_ALREADY_ENDED },
    conflict: { status: 409, code: API_ERROR_CODES.ACCESS_CHANGE_CONFLICT },
  };

const userRow = (user: UserListing): UsersPage["users"][number] => ({
  id: user.id,
  email: user.email,
  role: user.role,
  accessUntil: user.accessUntil?.toISOString() ?? null,
  status: user.status,
  invitedBy: user.invitedBy,
  expiresAt: user.expiresAt?.toISOString() ?? null,
  createdAt: user.createdAt.toISOString(),
  blockedAt: user.blockedAt?.toISOString() ?? null,
  lastSignInAt: user.lastSignInAt?.toISOString() ?? null,
});

// The value openapi() returns carries the route types for the Hono client (ADR-003, "API
// Conventions").
export const createEntitlementRoutes = ({
  flagGate,
  sameOriginJson,
  adminSameOriginJson,
  requirePermission,
  entitlementsOf,
  listUsers,
  changeAccess,
}: EntitlementRoutesDeps) => {
  const app = createOpenApiRoutes();
  app.use("/api/me/*", asMiddleware(flagGate), asMiddleware(sameOriginJson));
  // Admin writes come only from the admin origin (docs/adr/007-admin-app.md, "Sessions"). The
  // access module applies the same to /api/admin/*; repeated on purpose, so this module's routes
  // are guarded however the app is composed.
  app.use("/api/admin/users/*", asMiddleware(flagGate), asMiddleware(adminSameOriginJson));
  return app
    .openapi(entitlementsRoute(requirePermission), async (c) =>
      c.json({ features: await entitlementsOf(c.get("user")) }, 200),
    )
    .openapi(usersRoute(requirePermission), async (c) => {
      const { cursor, limit = USERS_PAGE_DEFAULT } = c.req.valid("query");
      const { users, more } = await listUsers({ cursor, limit });
      const rows = users.map(userRow);
      const last = rows.at(-1);
      return c.json({ users: rows, nextCursor: more && last ? usersCursor(last) : null }, 200);
    })
    .openapi(accessRoute(requirePermission), async (c) => {
      const body = c.req.valid("json");
      const change: AccessChange =
        "until" in body ? { kind: "until", until: body.until } : { kind: "end" };
      try {
        const { userId, accessUntil } = await changeAccess({
          userId: c.req.valid("param").id,
          change,
          actorId: c.get("user").id,
        });
        const changed: AccessChangeResponse = {
          id: userId,
          accessUntil: accessUntil.toISOString(),
        };
        return c.json(changed, 200);
      } catch (error) {
        if (!(error instanceof AccessChangeRefused)) throw error;
        const { status, code } = accessRefusals[error.problem];
        const refused: ApiError = { code, message: error.message };
        return c.json(refused, status);
      }
    });
};
