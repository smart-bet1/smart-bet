import { randomBytes } from "node:crypto";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import type { AuthConfig, RateLimitRule } from "../../../platform/config/index.ts";
import type { Db } from "../../../platform/db/index.ts";
import type { Logger } from "../../../platform/logger/index.ts";
import type { Mailer } from "../../../platform/mail/index.ts";
import { resetPasswordMail } from "../application/mails.ts";
import type { Role, SessionUser } from "../application/ports.ts";
import { isRole } from "../domain/permissions.ts";

export const AUTH_BASE_PATH = "/api/auth";

export type AuthDeps = {
  db: Db;
  config: AuthConfig;
  webOrigin: string;
  mailer: Mailer;
  log: Logger;
  /** Uses up the invite for this address and returns the role it grants, or null. */
  redeemInvite: (input: { token: string; email: string }) => Promise<Role | null>;
};

export const INVITE_INVALID = {
  code: "INVITE_INVALID",
  message: "The invite is unknown, used, expired or meant for another address",
};

const rule = ({ windowSeconds, max }: RateLimitRule) => ({ window: windowSeconds, max });

export function createAuth({ db, config, webOrigin, mailer, log, redeemInvite }: AuthDeps) {
  return betterAuth({
    appName: "Smart Bet",
    // The browser reaches the API through the web app's /api/auth proxy, so links and the trusted
    // origin are the web origin.
    baseURL: webOrigin,
    basePath: AUTH_BASE_PATH,
    // Without a configured secret (development and tests only; config requires one in production)
    // sessions simply do not survive a restart.
    secret: config.secret ?? randomBytes(32).toString("base64url"),
    database: prismaAdapter(db, { provider: "postgresql", transaction: true }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: config.passwordMinLength,
      resetPasswordTokenExpiresIn: config.resetTokenTtlSeconds,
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
      },
    },
    databaseHooks: {
      user: {
        create: {
          // Sign-up is open in Better Auth's sense, but every account needs a valid invite: this
          // hook runs for every user creation and denies by default.
          before: async (user, context) => {
            const token: unknown = context?.body?.inviteToken;
            const role =
              typeof token === "string" ? await redeemInvite({ token, email: user.email }) : null;
            if (!role) throw new APIError("FORBIDDEN", INVITE_INVALID);
            return { data: { ...user, role } };
          },
        },
      },
    },
    rateLimit: {
      // Better Auth enables it only in production by default; tests must see the same behaviour.
      enabled: true,
      storage: "database",
      customRules: {
        "/sign-in/*": rule(config.rateLimit.signIn),
        "/sign-up/*": rule(config.rateLimit.signIn),
        "/request-password-reset": rule(config.rateLimit.passwordReset),
      },
    },
    telemetry: { enabled: false },
    logger: {
      // Better Auth logs emails at info level ("Sign-up attempt for existing email"); our logger
      // redacts them, and warn keeps the noise down.
      level: "warn",
      log: (level, message, ...args) => log[level]({ args }, `better-auth: ${message}`),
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
