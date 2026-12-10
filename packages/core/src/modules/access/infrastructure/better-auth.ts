import { randomBytes } from "node:crypto";
import { AUTH_ERROR_CODES, FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { type BetterAuthPlugin, betterAuth, getCurrentAdapter } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware } from "better-auth/api";
import type { AuthConfig, RateLimitRule } from "../../../platform/config/index.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { Logger } from "../../../platform/logger/index.ts";
import type { Mailer } from "../../../platform/mail/index.ts";
import { assertMaySignIn, SignInBlocked } from "../application/blocks.ts";
import { checkInvite, redeemInvite } from "../application/invites.ts";
import { resetPasswordMail } from "../application/mails.ts";
import type { Clock, Random, SessionUser, SignInGate } from "../application/ports.ts";
import { isRole } from "../domain/permissions.ts";
import { adapterInviteLookup, adapterInviteRedemptionStore } from "./better-auth-invite-store.ts";
import { inviteSchema } from "./invite-schema.ts";
import { createPrismaSignInGate } from "./prisma-account-directory.ts";

export const AUTH_BASE_PATH = "/api/auth";

/** Better Auth's own limit, not configurable; checked early by the operator CLI. */
export const PASSWORD_MAX_LENGTH = 128;

export type AuthDeps = {
  db: Db;
  config: AuthConfig;
  webOrigin: string;
  /** Trusted for cookie-carrying requests too: admin proxies /api/auth/* on its own origin. */
  adminOrigin: string;
  mailer: Mailer;
  log: Logger;
  now: Clock;
  random: Random;
};

export const INVITE_INVALID = {
  code: AUTH_ERROR_CODES.INVITE_INVALID,
  message: "The invite is unknown, used, expired or meant for another address",
};

export const USER_BLOCKED = { code: AUTH_ERROR_CODES.USER_BLOCKED, message: SignInBlocked.message };

const rule = ({ windowSeconds, max }: RateLimitRule) => ({ window: windowSeconds, max });

const inviteFrom = (body: unknown) => {
  const { inviteToken, email } = (body ?? {}) as { inviteToken?: unknown; email?: unknown };
  return typeof inviteToken === "string" && typeof email === "string"
    ? { token: inviteToken, email }
    : null;
};

/**
 * Invite-only sign-up. The before-hook answers INVITE_INVALID for every request without a usable
 * invite, before Better Auth looks the address up, so sign-up cannot reveal which addresses have
 * accounts. The user-creation hook then uses the invite up inside the sign-up transaction.
 */
const invites = ({ now, random }: Pick<AuthDeps, "now" | "random">) =>
  ({
    id: "smart-bet-invites",
    schema: inviteSchema,
    hooks: {
      before: [
        {
          matcher: (context) => context.path === "/sign-up/email",
          handler: createAuthMiddleware(async (ctx) => {
            const invite = inviteFrom(ctx.body);
            const usable =
              invite !== null &&
              (await checkInvite({ store: adapterInviteLookup(ctx.context.adapter), now }, invite));
            if (!usable) throw new APIError("FORBIDDEN", INVITE_INVALID);
          }),
        },
      ],
    },
    init: () => ({
      options: {
        databaseHooks: {
          user: {
            create: {
              // Runs for every user creation, so it denies by default. Sign-up runs in a
              // transaction, and getCurrentAdapter returns the adapter bound to it.
              before: async (user, context) => {
                const invite = inviteFrom({ ...context?.body, email: user.email });
                const adapter = context ? await getCurrentAdapter(context.context.adapter) : null;
                const grant =
                  invite && adapter
                    ? await redeemInvite(
                        { store: adapterInviteRedemptionStore(adapter, random), now },
                        invite,
                      )
                    : null;
                if (!grant) throw new APIError("FORBIDDEN", INVITE_INVALID);
                return {
                  data: {
                    ...user,
                    role: grant.role,
                    accessUntil: grant.accessUntil,
                    // The operator CLI redeems an unsent invite by calling signUpEmail directly.
                    emailVerified: context?.request !== undefined,
                  },
                };
              },
            },
          },
        },
      },
    }),
  }) satisfies BetterAuthPlugin;

/** The application's refusal, in Better Auth's error shape. */
async function maySignIn(gate: SignInGate, userId: string, waitForBlock: boolean) {
  try {
    await assertMaySignIn({ gate }, userId, { waitForBlock });
  } catch (error) {
    if (error instanceof SignInBlocked) throw new APIError("FORBIDDEN", USER_BLOCKED);
    throw error;
  }
}

/**
 * Sign-ins: a blocked account gets no session, whichever way it would be created, and a
 * successful password sign-in is recorded as the account's last sign-in.
 */
const signIns = ({ gate, now, log }: { gate: SignInGate } & Pick<AuthDeps, "now" | "log">) =>
  ({
    id: "smart-bet-sign-ins",
    init: (auth) => ({
      options: {
        databaseHooks: {
          session: {
            create: {
              // Runs after the password was checked, so only the account's owner learns it is
              // blocked.
              // A plain read: it may run inside a transaction Better Auth holds on another
              // connection (sign-up, a password change), where a lock wait could deadlock.
              before: async (session) => maySignIn(gate, session.userId, false),
              after: async (session, context) => {
                // A block can commit between the check above and the insert. Checked again under a
                // share lock that waits for a block in progress, the session is then ended and the
                // sign-in refused (docs/adr/008-blocked-accounts-and-last-sign-in.md).
                try {
                  await maySignIn(gate, session.userId, true);
                } catch (error) {
                  await auth.internalAdapter.deleteSession(session.token);
                  throw error;
                }
                // Sign-up also opens a session, but only a sign-in counts as one.
                if (context?.path !== "/sign-in/email") return;
                try {
                  await auth.internalAdapter.updateUser(session.userId, { lastSignInAt: now() });
                } catch (error) {
                  // The sign-in itself succeeded; a missed timestamp must not undo it.
                  log.error({ err: error }, "last sign-in not recorded");
                }
              },
            },
          },
        },
      },
    }),
  }) satisfies BetterAuthPlugin;

const LOG_LEVELS = new Set(["debug", "info", "warn", "error"]);

export function createAuth({
  db,
  config,
  webOrigin,
  adminOrigin,
  mailer,
  log,
  now,
  random,
}: AuthDeps) {
  return betterAuth({
    appName: "Smart Bet",
    // The browser reaches the API through each frontend's /api/auth proxy. Links lead to web, and
    // both origins are trusted (docs/adr/007-admin-app.md, "Sessions").
    baseURL: webOrigin,
    trustedOrigins: [webOrigin, adminOrigin],
    basePath: AUTH_BASE_PATH,
    // Without a configured secret (development and tests only; config requires one in production)
    // sessions simply do not survive a restart.
    secret: config.secret ?? randomBytes(32).toString("base64url"),
    // Sign-up writes the user, its credentials, its session and the used invite in one transaction.
    database: prismaAdapter(db, { provider: "postgresql", transaction: true }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: config.passwordMinLength,
      resetPasswordTokenExpiresIn: config.resetTokenTtlSeconds,
      // A reset ends every session, so a stolen session does not outlive the new password.
      revokeSessionsOnPasswordReset: true,
      // Better Auth's own link goes through a redirect endpoint; the web page takes the token.
      sendResetPassword: async ({ user, token }) => {
        const link = `${webOrigin}/reset-password?token=${encodeURIComponent(token)}`;
        await mailer.send(resetPasswordMail(user.email, link));
      },
    },
    session: { expiresIn: config.sessionTtlSeconds },
    user: {
      additionalFields: {
        // input: false — sign-up and update-user cannot set it; only the invite decides.
        role: { type: "string", required: false, defaultValue: "user", input: false },
        // Set from the invite only. Not returned: the entitlements module decides what it means.
        accessUntil: { type: "date", required: false, input: false, returned: false },
        // Set by the admin block route and the sign-in hooks only.
        blockedAt: { type: "date", required: false, input: false, returned: false },
        lastSignInAt: { type: "date", required: false, input: false, returned: false },
      },
    },
    plugins: [invites({ now, random }), signIns({ gate: createPrismaSignInGate(db), now, log })],
    rateLimit: {
      // Better Auth enables it only in production by default; tests must see the same behaviour.
      enabled: true,
      storage: "database",
      customRules: {
        "/sign-in/*": rule(config.rateLimit.signIn),
        "/sign-up/*": rule(config.rateLimit.signIn),
        "/request-password-reset": rule(config.rateLimit.passwordReset),
        // Web and admin read the session on every render, and the signed cookie already guards it:
        // a per-IP limit would fail page renders for users behind one NAT (ADR-010).
        "/get-session": false,
      },
    },
    // Rate limits count per client address, read only from the header the frontends set. Never
    // x-forwarded-for: a proxy in front of the API could append to it and merge every client.
    advanced: { ipAddress: { ipAddressHeaders: [FORWARDED_CLIENT_IP_HEADER] } },
    telemetry: { enabled: false },
    logger: {
      // Better Auth logs emails at info level ("Sign-up attempt for existing email"); our logger
      // redacts them, and warn keeps the noise down.
      level: "warn",
      log: (level, message, ...args) => {
        // Better Auth also has "success"; anything pino does not know is logged as info.
        const target = LOG_LEVELS.has(level) ? level : "info";
        log[target]({ args }, `better-auth: ${message}`);
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

export const sessionUserFrom =
  (auth: Auth) =>
  async (headers: Headers): Promise<SessionUser | null> => {
    const session = await auth.api.getSession({ headers });
    if (!session) return null;
    const role: unknown = session.user.role;
    // A role outside the map grants nothing.
    return isRole(role) ? { id: session.user.id, role } : null;
  };
