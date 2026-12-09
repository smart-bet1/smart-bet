import { flags as flagList } from "@smart-bet/contracts";
import { createAccess, createEntitlements, createFeedback } from "@smart-bet/core";
import type { AuthConfig } from "@smart-bet/core/platform/config";
import { createDb } from "@smart-bet/core/platform/db";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createLogger, type Logger } from "@smart-bet/core/platform/logger";
import type { Mail } from "@smart-bet/core/platform/mail";
import { createApp } from "./app.ts";
import { createReadinessProbe } from "./readiness.ts";

// Builds the real api app with the access and entitlements modules for tests, with mail kept in
// memory.

export const WEB_ORIGIN = "http://localhost:3000";
/** The only origin allowed to write to /api/admin/* (docs/adr/007-admin-app.md). */
export const ADMIN_ORIGIN = "http://127.0.0.1:3002";

export const testAuthConfig: AuthConfig = {
  secret: "test-secret-that-is-at-least-32-characters",
  sessionTtlSeconds: 604_800,
  passwordMinLength: 8,
  resetTokenTtlSeconds: 3_600,
  inviteTtlSeconds: 604_800,
  rateLimit: {
    signIn: { windowSeconds: 10, max: 3 },
    passwordReset: { windowSeconds: 60, max: 3 },
  },
};

/** The invite clock in tests (ADR-003, "Testing": fixed clock). */
export const NOW = new Date("2026-12-07T12:00:00Z");

/** An access-until date after NOW, for test users. */
export const ACCESS_UNTIL = new Date("2027-01-01T00:00:00Z");

type Options = { databaseUrl: string; accounts?: boolean; now?: () => Date; log?: Logger };

export function createTestApp({
  databaseUrl,
  accounts = true,
  now = () => NOW,
  log = createLogger({ service: "api", level: "silent" }),
}: Options) {
  const db = createDb(databaseUrl);
  const flags = createFlags(flagList, { accounts });
  const mails: Mail[] = [];
  const access = createAccess({
    db,
    config: { auth: testAuthConfig, webOrigin: WEB_ORIGIN, adminOrigin: ADMIN_ORIGIN },
    flags,
    mailer: { send: async (mail) => void mails.push(mail) },
    log,
    now,
  });
  const entitlements = createEntitlements({
    db,
    flags,
    webOrigin: WEB_ORIGIN,
    adminOrigin: ADMIN_ORIGIN,
    requirePermission: access.requirePermission,
    listAccounts: access.listAccounts,
    now,
  });
  const feedback = createFeedback({
    db,
    flags,
    webOrigin: WEB_ORIGIN,
    adminOrigin: ADMIN_ORIGIN,
    requirePermission: access.requirePermission,
  });
  const isReady = createReadinessProbe(async () => db.$queryRaw`SELECT 1`);
  const app = createApp({ flags, log, isReady, access, entitlements, feedback });
  return { app, db, access, entitlements, mails };
}
