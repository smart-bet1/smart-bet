import { createRoute } from "@hono/zod-openapi";
import {
  API_ERROR_CODES,
  type ApiErrorCode,
  AUDIT_PAGE_DEFAULT,
  type AuditPage,
  adminMeSchema,
  auditCursor,
  auditPageSchema,
  auditQuerySchema,
  type BlockResponse,
  blockResponseSchema,
  inviteRequestSchema,
  inviteResponseSchema,
  resendInviteRequestSchema,
} from "@smart-bet/contracts";
import type { Context, MiddlewareHandler } from "hono";
import { z } from "zod";
import {
  createOpenApiRoutes,
  errorResponse,
  jsonContent,
  onRefusal,
  refusalResponse,
} from "../../../platform/http/index.ts";
import { nextCursor } from "../../../platform/pagination/index.ts";
import type { AuditSearch } from "../application/audit.ts";
import { type BlockProblem, BlockRefused } from "../application/blocks.ts";
import { AccessUntilInvalid, type InviteProblem, InviteRefused } from "../application/invites.ts";
import type { AuditCursor, AuditListing } from "../application/ports.ts";
import type { AccessUntilProblem, Invite } from "../domain/invite.ts";
import type { Permission } from "../domain/permissions.ts";
import { asMiddleware, publicRoute } from "./policy.ts";

export type AccessRoutesDeps = {
  /** Hides every route of the module while the `accounts` flag is off. */
  flagGate: MiddlewareHandler;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  /** Better Auth's request handler. */
  handleAuth: (request: Request) => Promise<Response>;
  inviteUser: (input: { email: string; accessUntil: Date; actorId: string }) => Promise<{
    id: string;
    email: string;
    expiresAt: Date;
    accessUntil: Date | null;
  }>;
  resendInvite: (input: {
    inviteId: string;
    accessUntil: Date;
    actorId: string;
  }) => Promise<Invite>;
  blockUser: (input: { userId: string; actorId: string }) => Promise<BlockResult>;
  unblockUser: (input: { userId: string; actorId: string }) => Promise<BlockResult>;
  listAudit: (page: {
    search: AuditSearch;
    cursor?: AuditCursor | undefined;
    limit: number;
  }) => Promise<{ records: AuditListing[]; more: boolean }>;
};

type BlockResult = { userId: string; blockedAt: Date | null };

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
      409: errorResponse("The address already has an account (ACCOUNT_EXISTS)"),
      415: errorResponse("Body is not JSON"),
    },
  });

const resendRoute = (requirePermission: AccessRoutesDeps["requirePermission"]) =>
  createRoute({
    method: "post",
    path: "/api/admin/invites/{id}/resend",
    summary:
      "Email an unused invite again with a new link and last day; the old link stops working",
    middleware: [requirePermission("users.invite")] as const,
    request: {
      params: z.object({ id: z.uuid() }),
      body: { required: true, content: jsonContent(resendInviteRequestSchema) },
    },
    responses: {
      200: { description: "Invite mailed again", content: jsonContent(inviteResponseSchema) },
      400: errorResponse(
        "Invalid ID or body (BAD_REQUEST), or a day that has passed (ACCESS_UNTIL_INVALID)",
      ),
      401: errorResponse("No session"),
      403: errorResponse("Missing permission, or a write from another origin"),
      404: errorResponse("No such invite (INVITE_NOT_FOUND), or accounts are off"),
      409: errorResponse(
        "Used or replaced (INVITE_USED), replaced by a newer unused invite (INVITE_REPLACED), " +
          "of a role not invited here (INVITE_ROLE_NOT_ALLOWED), or its address already has " +
          "an account (ACCOUNT_EXISTS)",
      ),
      415: errorResponse("Body is not JSON"),
    },
  });

const inviteRefusals = {
  notFound: { status: 404, code: API_ERROR_CODES.INVITE_NOT_FOUND },
  used: { status: 409, code: API_ERROR_CODES.INVITE_USED },
  replaced: { status: 409, code: API_ERROR_CODES.INVITE_REPLACED },
  otherRole: { status: 409, code: API_ERROR_CODES.INVITE_ROLE_NOT_ALLOWED },
  accountExists: { status: 409, code: API_ERROR_CODES.ACCOUNT_EXISTS },
} satisfies Record<InviteProblem, { status: 404 | 409; code: ApiErrorCode }>;

const inviteAccountExists = onRefusal(InviteRefused, {
  accountExists: inviteRefusals.accountExists,
});
const resendRefusal = onRefusal(InviteRefused, inviteRefusals);
const invalidAccessUntil = { status: 400, code: API_ERROR_CODES.ACCESS_UNTIL_INVALID } as const;
const accessUntilRefusal = onRefusal(AccessUntilInvalid, {
  required: invalidAccessUntil,
  inPast: invalidAccessUntil,
  notAllowed: invalidAccessUntil,
} satisfies Record<AccessUntilProblem, typeof invalidAccessUntil>);

const inviteBody = (invite: Pick<Invite, "id" | "email" | "expiresAt" | "accessUntil">) => ({
  id: invite.id,
  email: invite.email,
  expiresAt: invite.expiresAt.toISOString(),
  accessUntil: invite.accessUntil?.toISOString() ?? null,
});

const blockRoute = (
  requirePermission: AccessRoutesDeps["requirePermission"],
  action: "block" | "unblock",
) =>
  createRoute({
    method: "post",
    path: `/api/admin/users/{id}/${action}`,
    summary:
      action === "block"
        ? "Block a user: no sign-in, and every session ends; the access-until date stays"
        : "Unblock a user: sign-in works again, with the access-until date unchanged",
    middleware: [requirePermission("users.block")] as const,
    request: { params: z.object({ id: z.string().min(1).max(100) }) },
    responses: {
      200: {
        description: action === "block" ? "Blocked" : "Unblocked",
        content: jsonContent(blockResponseSchema),
      },
      400: errorResponse("Invalid ID"),
      401: errorResponse("No session"),
      403: errorResponse("Missing permission, or a write from another origin"),
      404: errorResponse("No such account (USER_NOT_FOUND), or accounts are off"),
      409: errorResponse(
        action === "block"
          ? "The admin's own account (BLOCK_SELF), another admin (BLOCK_ADMIN), or already " +
              "blocked (USER_ALREADY_BLOCKED)"
          : "Not blocked (USER_NOT_BLOCKED)",
      ),
      415: errorResponse("Body is not JSON"),
    },
  });

const blockRefusals: Record<BlockProblem, { status: 404 | 409; code: ApiErrorCode }> = {
  noAccount: { status: 404, code: API_ERROR_CODES.USER_NOT_FOUND },
  self: { status: 409, code: API_ERROR_CODES.BLOCK_SELF },
  admin: { status: 409, code: API_ERROR_CODES.BLOCK_ADMIN },
  alreadyBlocked: { status: 409, code: API_ERROR_CODES.USER_ALREADY_BLOCKED },
  notBlocked: { status: 409, code: API_ERROR_CODES.USER_NOT_BLOCKED },
};
const blockRefusal = onRefusal(BlockRefused, blockRefusals);

// Read-only on purpose: the audit table is append-only (ADR-003, "Users, Access and Billing"), so
// no route edits or deletes a record.
const auditRoute = (requirePermission: AccessRoutesDeps["requirePermission"]) =>
  createRoute({
    method: "get",
    path: "/api/admin/audit",
    summary: "The audit log of admin actions and access changes, newest first, filtered",
    middleware: [requirePermission("audit.read")] as const,
    request: { query: auditQuerySchema },
    responses: {
      200: { description: "One page of audit records", content: jsonContent(auditPageSchema) },
      400: errorResponse("Invalid cursor, limit or filter"),
      401: errorResponse("No session"),
      403: errorResponse("Not an admin"),
      404: errorResponse("Accounts are off"),
    },
  });

const auditRow = (record: AuditListing): AuditPage["records"][number] => ({
  id: record.id,
  at: record.at.toISOString(),
  actor: record.actorId === null ? null : { id: record.actorId, email: record.actorEmail },
  action: record.action,
  target: { type: record.targetType, id: record.targetId, email: record.targetEmail },
  before: record.before,
  after: record.after,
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
  requirePermission,
  handleAuth,
  inviteUser,
  resendInvite,
  blockUser,
  unblockUser,
  listAudit,
}: AccessRoutesDeps) {
  const app = createOpenApiRoutes();
  app.use("/api/auth/*", asMiddleware(flagGate));

  // Sign-in, sign-up with an invite, sign-out, sessions and password reset. Better Auth's own
  // routes, validation and error shape, so not part of the OpenAPI document (ADR-005).
  app.on(["GET", "POST"], "/api/auth/*", publicRoute(), (c) => handleAuth(c.req.raw));

  const blocking =
    (write: AccessRoutesDeps["blockUser"]) =>
    async (c: Pick<Context, "json">, userId: string, actorId: string) => {
      try {
        const { blockedAt } = await write({ userId, actorId });
        const body: BlockResponse = { id: userId, blockedAt: blockedAt?.toISOString() ?? null };
        return c.json(body, 200);
      } catch (error) {
        return refusalResponse(c, error, blockRefusal);
      }
    };
  const block = blocking(blockUser);
  const unblock = blocking(unblockUser);

  const me = adminMeRoute(requirePermission);
  const audit = auditRoute(requirePermission);
  const invite = inviteRoute(requirePermission);
  const resend = resendRoute(requirePermission);
  const blockAccount = blockRoute(requirePermission, "block");
  const unblockAccount = blockRoute(requirePermission, "unblock");
  const adminGates = createOpenApiRoutes();
  for (const route of [me, audit, invite, resend, blockAccount, unblockAccount])
    adminGates.use(route.getRoutingPath(), asMiddleware(flagGate));

  const routes = app
    .openapi(me, (c) => {
      const { id, role } = c.get("user");
      return c.json({ id, role }, 200);
    })
    .openapi(audit, async (c) => {
      const { cursor, limit = AUDIT_PAGE_DEFAULT, ...search } = c.req.valid("query");
      const { records, more } = await listAudit({ search, cursor, limit });
      const rows = records.map(auditRow);
      return c.json({ records: rows, nextCursor: nextCursor(rows, more, auditCursor) }, 200);
    })
    .openapi(invite, async (c) => {
      try {
        const invite = await inviteUser({ ...c.req.valid("json"), actorId: c.get("user").id });
        return c.json(inviteBody(invite), 201);
      } catch (error) {
        return refusalResponse(c, error, inviteAccountExists, accessUntilRefusal);
      }
    })
    .openapi(resend, async (c) => {
      try {
        const invite = await resendInvite({
          inviteId: c.req.valid("param").id,
          accessUntil: c.req.valid("json").accessUntil,
          actorId: c.get("user").id,
        });
        return c.json(inviteBody(invite), 200);
      } catch (error) {
        return refusalResponse(c, error, accessUntilRefusal, resendRefusal);
      }
    })
    .openapi(blockAccount, (c) => block(c, c.req.valid("param").id, c.get("user").id))
    .openapi(unblockAccount, (c) => unblock(c, c.req.valid("param").id, c.get("user").id));
  return { routes, adminGates };
}
