import { type ApiError, accessUntilDateSchema } from "@smart-bet/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { AccessUntilInvalid } from "../domain/invite.ts";
import type { Permission } from "../domain/permissions.ts";
import { asMiddleware, publicRoute } from "./policy.ts";

export type AccessRoutesDeps = {
  /** Hides every route of the module while the `accounts` flag is off. */
  flagGate: MiddlewareHandler;
  /** The only origin allowed to send cookie-authenticated writes. */
  webOrigin: string;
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

// accessUntil: YYYY-MM-DD, access through the end of that day in UTC.
const inviteBody = z.object({ email: z.email(), accessUntil: accessUntilDateSchema });

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const unsupportedMediaType: ApiError = {
  code: "UNSUPPORTED_MEDIA_TYPE",
  message: "Send the body as application/json",
};

const crossOrigin: ApiError = { code: "FORBIDDEN", message: "Cross-origin request refused" };

/**
 * Cookie-authenticated routes outside Better Auth (`/api/admin/*`, `/api/me/*`): a write must name
 * the web origin and carry JSON. A cross-site page can post a form without asking, but a JSON
 * request needs a CORS preflight, which the API never grants. Hono's csrf() checks forms only.
 */
export const sameOriginJson =
  (webOrigin: string): MiddlewareHandler =>
  async (c, next) => {
    if (SAFE_METHODS.has(c.req.method)) return next();
    if (c.req.header("origin") !== webOrigin) return c.json(crossOrigin, 403);
    const type = c.req.header("content-type") ?? "";
    if (!/^application\/json\b/i.test(type)) return c.json(unsupportedMediaType, 415);
    return next();
  };

export function createAccessRoutes({
  flagGate,
  webOrigin,
  requirePermission,
  handleAuth,
  inviteUser,
}: AccessRoutesDeps) {
  const app = new Hono();
  app.use("/api/auth/*", asMiddleware(flagGate));
  app.use("/api/admin/*", asMiddleware(flagGate), asMiddleware(sameOriginJson(webOrigin)));

  // Sign-in, sign-up with an invite, sign-out, sessions and password reset (Better Auth).
  app.on(["GET", "POST"], "/api/auth/*", publicRoute(), (c) => handleAuth(c.req.raw));

  app.post("/api/admin/invites", requirePermission("users.invite"), async (c) => {
    const parsed = inviteBody.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) {
      const error: ApiError = {
        code: "BAD_REQUEST",
        message: "Invalid request body",
        details: z.flattenError(parsed.error).fieldErrors,
      };
      return c.json(error, 400);
    }
    try {
      const invite = await inviteUser({ ...parsed.data, actorId: c.get("user").id });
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

  return app;
}
