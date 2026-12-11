import type { AccessConfig } from "../../platform/config/index.ts";
import type { Db } from "../../platform/db/index.ts";
import { type Flags, requireFlag } from "../../platform/flags/index.ts";
import type { Logger } from "../../platform/logger/index.ts";
import type { Mailer } from "../../platform/mail/index.ts";
import { listAccounts } from "./application/accounts.ts";
import { listAudit } from "./application/audit.ts";
import { blockUser, unblockUser } from "./application/blocks.ts";
import { issueInvite, resendInvite, sendInvite } from "./application/invites.ts";
import type { AccountCursor, Clock, Random } from "./application/ports.ts";
import { systemRandom } from "./application/tokens.ts";
import type { Role } from "./domain/permissions.ts";
import { createRequirePermission } from "./http/policy.ts";
import { createAccessRoutes } from "./http/routes.ts";
import { createAuth, PASSWORD_MAX_LENGTH, sessionUserFrom } from "./infrastructure/better-auth.ts";
import {
  createPrismaAccountCounts,
  createPrismaAccountDirectory,
  createPrismaBlockStore,
} from "./infrastructure/prisma-account-directory.ts";
import { createPrismaAuditLog } from "./infrastructure/prisma-audit-log.ts";
import {
  createPrismaAccountLookup,
  createPrismaInviteStore,
} from "./infrastructure/prisma-invite-store.ts";

// Access module: accounts, sessions, invites, roles and permissions (ADR-003, "Users, Access and
// Billing"). Other modules guard their routes with `requirePermission` from here.

export { AccessUntilInvalid, InviteRefused } from "./application/invites.ts";
export type {
  AccountCursor,
  AccountEntry,
  AuditEntry,
  SessionUser,
} from "./application/ports.ts";
export { normalizeEmail } from "./domain/invite.ts";
export {
  hasPermission,
  type Permission,
  permissions,
  type Role,
  roles,
} from "./domain/permissions.ts";
export {
  asMiddleware,
  isMiddleware,
  publicRoute,
  type RoutePolicy,
  routePolicy,
  UNAUTHENTICATED,
} from "./http/policy.ts";
export { INVITE_INVALID, USER_BLOCKED } from "./infrastructure/better-auth.ts";

export type AccessDeps = {
  db: Db;
  config: Pick<AccessConfig, "auth" | "webOrigin" | "adminOrigin">;
  flags: Flags;
  mailer: Mailer;
  log: Logger;
  now?: Clock;
  random?: Random;
};

export function createAccess({
  db,
  config,
  flags,
  mailer,
  log,
  now = () => new Date(),
  random = systemRandom,
}: AccessDeps) {
  const store = createPrismaInviteStore(db);
  const accountExists = createPrismaAccountLookup(db);
  const inviteDeps = {
    store,
    now,
    random,
    ttlSeconds: config.auth.inviteTtlSeconds,
    accountExists,
  };
  const auth = createAuth({
    db,
    config: config.auth,
    webOrigin: config.webOrigin,
    adminOrigin: config.adminOrigin,
    mailer,
    log,
    now,
    random,
  });
  const requirePermission = createRequirePermission(sessionUserFrom(auth));

  const sendInviteDeps = { ...inviteDeps, mailer, webOrigin: config.webOrigin };
  const blockDeps = { store: createPrismaBlockStore(db), now };
  const auditDeps = { log: createPrismaAuditLog(db) };

  const { routes, adminGates } = createAccessRoutes({
    flagGate: requireFlag(flags, "accounts"),
    requirePermission,
    handleAuth: (request) => auth.handler(request),
    inviteUser: (input) => sendInvite(sendInviteDeps, { ...input, role: "user" }),
    // Only invites of the role the invite route issues may be sent again from the admin area.
    resendInvite: (input) => resendInvite(sendInviteDeps, { ...input, role: "user" }),
    blockUser: (input) => blockUser(blockDeps, input),
    unblockUser: (input) => unblockUser(blockDeps, input),
    listAudit: (page) => listAudit(auditDeps, page),
  });

  const directory = createPrismaAccountDirectory(db);
  /** Accounts and pending invites, newest first, for the admin users screen. */
  const listAccountPage = (page: { cursor?: AccountCursor | undefined; limit: number }) =>
    listAccounts({ directory }, page);

  /**
   * Operator command: emails an invite to register as a user, the same way the admin route does.
   * No signed-in user acts, so the audit record has no actor. The token only travels in the mail.
   */
  const inviteUser = (input: { email: string; accessUntil: Date }) =>
    sendInvite(sendInviteDeps, { ...input, actorId: null, role: "user" });

  /**
   * Operator command, never an HTTP route: creates an account with the given role through the same
   * invite path a person would take, without sending or printing the invite. `accessUntil` is
   * required for a role whose access ends and refused for one whose access never ends.
   */
  const createAccount = async (input: {
    email: string;
    password: string;
    role: Role;
    accessUntil?: Date;
  }) => {
    // Checked before the invite exists, so a mistake does not leave an unused invite behind.
    if (await accountExists(input.email))
      throw new Error("This email address already has an account");
    const { length } = input.password;
    if (length < config.auth.passwordMinLength || length > PASSWORD_MAX_LENGTH)
      throw new Error(
        `Password must be ${config.auth.passwordMinLength} to ${PASSWORD_MAX_LENGTH} characters`,
      );
    const { token } = await issueInvite(inviteDeps, {
      email: input.email,
      role: input.role,
      accessUntil: input.accessUntil ?? null,
      actorId: null,
    });
    // inviteToken is read by the invite hooks, so it is not part of Better Auth's body type.
    const body = { email: input.email, password: input.password, name: "", inviteToken: token };
    const created = await auth.api.signUpEmail({ body });
    // Sign-up also signs in; nobody will use that session, so it is ended at once.
    if (created.token) await (await auth.$context).internalAdapter.deleteSession(created.token);
    return { id: created.user.id, email: created.user.email };
  };

  return {
    routes,
    adminGates,
    requirePermission,
    createAccount,
    inviteUser,
    listAccounts: listAccountPage,
    betaCounts: createPrismaAccountCounts(db),
  };
}

export type Access = ReturnType<typeof createAccess>;

/** The access routes' type, for the typed Hono client: `hc<AccessClient>(apiUrl)`. */
export type AccessClient = Access["routes"];
