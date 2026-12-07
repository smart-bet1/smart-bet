import type { ApiError } from "@smart-bet/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { sameOriginJson } from "../../../platform/http/index.ts";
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
  inviteUser: (input: { email: string; actorId: string }) => Promise<{
    id: string;
    email: string;
    expiresAt: Date;
  }>;
};

const inviteBody = z.object({ email: z.email() });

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
    const invite = await inviteUser({ email: parsed.data.email, actorId: c.get("user").id });
    return c.json(
      { id: invite.id, email: invite.email, expiresAt: invite.expiresAt.toISOString() },
      201,
    );
  });

  return app;
}
