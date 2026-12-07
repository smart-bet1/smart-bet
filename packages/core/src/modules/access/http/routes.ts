import { createRoute } from "@hono/zod-openapi";
import {
  type ApiError,
  adminMeSchema,
  inviteRequestSchema,
  inviteResponseSchema,
} from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import {
  createOpenApiRoutes,
  errorResponse,
  jsonContent,
  sameOriginJson,
} from "../../../platform/http/index.ts";
import { AccessUntilInvalid } from "../domain/invite.ts";
import { type Permission, permissionsOf } from "../domain/permissions.ts";
import { asMiddleware, publicRoute } from "./policy.ts";

export type AccessRoutesDeps = {
  /** Hides every route of the module while the `accounts` flag is off. */
  flagGate: MiddlewareHandler;
  /** The only origin allowed to send cookie-authenticated writes to /api/admin/*. */
  adminOrigin: string;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  /** Better Auth's request handler. */
  handleAuth: (request: Request) => Promise<Response>;
  inviteUser: (input: { email: string; accessUntil: Date; actorId: string }) => Promise<{
    id: string;
    email: string;
    expiresAt: Date;
    accessUntil: Date | null;
  }>;
};

const inviteRoute = (requirePermission: AccessRoutesDeps["requirePermission"]) =>
  createRoute({
    method: "post",
    path: "/api/admin/invites",
    summary: "Invite a user to the closed beta",
    middleware: [requirePermission("users.invite")] as const,
    request: { body: { required: true, content: jsonContent(inviteRequestSchema) } },
    responses: {
      201: { description: "Invite created and mailed", content: jsonContent(inviteResponseSchema) },
      400: errorResponse(
        "Invalid body (BAD_REQUEST) or a day that has passed (ACCESS_UNTIL_INVALID)",
      ),
      401: errorResponse("No session"),
      403: errorResponse("Missing permission, or a write from another origin"),
      404: errorResponse("Accounts are off"),
      415: errorResponse("Body is not JSON"),
    },
  });

const adminMeRoute = (requirePermission: AccessRoutesDeps["requirePermission"]) =>
  createRoute({
    method: "get",
    path: "/api/admin/me",
    summary: "Whether the signed-in user may use the admin app",
    middleware: [requirePermission("admin.access")] as const,
    responses: {
      200: { description: "The signed-in admin", content: jsonContent(adminMeSchema) },
      401: errorResponse("No session"),
      403: errorResponse("Not an admin"),
      404: errorResponse("Accounts are off"),
    },
  });

export function createAccessRoutes({
  flagGate,
  adminOrigin,
  requirePermission,
  handleAuth,
  inviteUser,
}: AccessRoutesDeps) {
  const app = createOpenApiRoutes();
  app.use("/api/auth/*", asMiddleware(flagGate));
  // Admin writes come only from the admin origin, so a page on the web origin cannot make an
  // admin's browser send them (docs/adr/007-admin-app.md, "Sessions").
  app.use("/api/admin/*", asMiddleware(flagGate), asMiddleware(sameOriginJson(adminOrigin)));

  // Sign-in, sign-up with an invite, sign-out, sessions and password reset. Better Auth's own
  // routes, validation and error shape, so not part of the OpenAPI document (ADR-005).
  app.on(["GET", "POST"], "/api/auth/*", publicRoute(), (c) => handleAuth(c.req.raw));

  return app
    .openapi(adminMeRoute(requirePermission), (c) => {
      const { id, role } = c.get("user");
      return c.json({ id, role, permissions: permissionsOf(role) }, 200);
    })
    .openapi(inviteRoute(requirePermission), async (c) => {
      try {
        const invite = await inviteUser({ ...c.req.valid("json"), actorId: c.get("user").id });
        return c.json(
          {
            id: invite.id,
            email: invite.email,
            expiresAt: invite.expiresAt.toISOString(),
            accessUntil: invite.accessUntil?.toISOString() ?? null,
          },
          201,
        );
      } catch (error) {
        if (!(error instanceof AccessUntilInvalid)) throw error;
        const refused: ApiError = { code: "ACCESS_UNTIL_INVALID", message: error.message };
        return c.json(refused, 400);
      }
    });
}
