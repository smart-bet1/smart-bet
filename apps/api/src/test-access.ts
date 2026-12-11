import { strictEqual } from "node:assert";
import { randomUUID } from "node:crypto";
import { FORWARDED_CLIENT_IP_HEADER, flags as flagList } from "@smart-bet/contracts";
import * as core from "@smart-bet/core";
import type { AuthConfig } from "@smart-bet/core/platform/config";
import { createDb } from "@smart-bet/core/platform/db";
import { createFlags } from "@smart-bet/core/platform/flags";
import { dataJobsIn, type JobDefinition } from "@smart-bet/core/platform/jobs";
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

export const PASSWORD = "correct horse battery";

// The test database persists across runs, so account data still needs unique email addresses.
export const newEmail = (prefix = "") => `${prefix}${randomUUID()}@example.com`;

// Each file gets its own /16 because rate limit counters are shared across workers.
const ipNamespaces = {
  access: "172.16.",
  admin: "172.17.",
  audit: "172.18.",
  entitlements: "172.19.",
  feedback: "172.20.",
  users: "172.21.",
  matches: "172.22.",
  dataHealth: "172.23.",
  savedFilters: "172.24.",
  betaOverview: "172.25.",
};

type Call = {
  ip?: string;
  cookie?: string;
  body?: unknown;
  method?: string;
  origin?: string | null;
  contentType?: string | null;
  /** What a proxy in front of the API might have appended; the API must ignore it. */
  forwardedFor?: string;
};

const originFor = (path: string) => (path.startsWith("/api/admin/") ? ADMIN_ORIGIN : WEB_ORIGIN);

export async function createAccessFixtures(
  { app, db, access }: Pick<ReturnType<typeof createTestApp>, "app" | "db" | "access">,
  suite: keyof typeof ipNamespaces,
  defaultOrigin?: string | null,
) {
  const prefix = ipNamespaces[suite];
  // Run only one integration invocation per test database. Each suite owns its prefix and
  // clears that prefix so a quick rerun does not inherit the previous rate limit window.
  await db.rateLimit.deleteMany({ where: { key: { startsWith: prefix } } });

  let nextAddress = 1;
  const newIp = () => {
    if (nextAddress >= 65_535) throw new Error(`Test IPv4 range exhausted for ${suite}`);
    const address = nextAddress++;
    return `${prefix}${Math.floor(address / 256)}.${address % 256}`;
  };

  const call = (
    path: string,
    {
      ip = newIp(),
      cookie,
      body,
      method = "POST",
      origin = defaultOrigin === undefined ? originFor(path) : defaultOrigin,
      contentType = "application/json",
      forwardedFor,
    }: Call = {},
  ) =>
    app.request(path, {
      method,
      headers: {
        ...(contentType === null ? {} : { "content-type": contentType }),
        [FORWARDED_CLIENT_IP_HEADER]: ip,
        ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}),
        ...(origin === null ? {} : { origin }),
        ...(cookie ? { cookie } : {}),
      },
      // Send a string as-is so malformed JSON can reach the API.
      ...(body === undefined
        ? {}
        : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });

  const signedIn = async (email: string, origin?: string) => {
    const res = await call("/api/auth/sign-in/email", {
      ...(origin === undefined ? {} : { origin }),
      body: { email, password: PASSWORD },
    });
    strictEqual(res.status, 200, "Fixture sign-in should succeed");
    return res.headers
      .getSetCookie()
      .map((line) => line.split(";")[0])
      .join("; ");
  };

  const createSignedIn = async (role: "user" | "admin", origin?: string) => {
    const email = newEmail();
    const { id } = await access.createAccount({
      email,
      password: PASSWORD,
      role,
      ...(role === "user" ? { accessUntil: ACCESS_UNTIL } : {}),
    });
    return { id, email, cookie: await signedIn(email, origin) };
  };

  return { call, signedIn, createSignedIn, newIp };
}

type Options = {
  databaseUrl: string;
  accounts?: boolean;
  betaOverviewOn?: boolean;
  matchGridOn?: boolean;
  /** The jobs the data health report shows; every data job the core exports by default. */
  dataJobs?: JobDefinition<object>[];
  savedFiltersOn?: boolean;
  now?: () => Date;
  log?: Logger;
};

/** How old imported data may be before the test app calls it stale: 3 hours. */
export const STALE_AFTER_SECONDS = 10_800;

/** The small-sample threshold the test app returns with every page. */
export const SMALL_SAMPLE_THRESHOLD = 10;

/** Most saved filters a test user may keep: small, so the limit test stays quick. */
export const SAVED_FILTER_LIMIT = 3;

export function createTestApp({
  databaseUrl,
  accounts = true,
  betaOverviewOn,
  matchGridOn = true,
  dataJobs = dataJobsIn(core),
  savedFiltersOn = true,
  now = () => NOW,
  log = createLogger({ service: "api", level: "silent" }),
}: Options) {
  const db = createDb(databaseUrl);
  const flags = createFlags(flagList, {
    accounts,
    ...(betaOverviewOn === undefined ? {} : { betaOverview: betaOverviewOn }),
    matchGrid: matchGridOn,
    savedFilters: savedFiltersOn,
  });
  const mails: Mail[] = [];
  const access = core.createAccess({
    db,
    config: { auth: testAuthConfig, webOrigin: WEB_ORIGIN, adminOrigin: ADMIN_ORIGIN },
    flags,
    mailer: { send: async (mail) => void mails.push(mail) },
    log,
    now,
  });
  const entitlements = core.createEntitlements({
    db,
    flags,
    webOrigin: WEB_ORIGIN,
    requirePermission: access.requirePermission,
    listAccounts: access.listAccounts,
    now,
  });
  const feedback = core.createFeedback({
    db,
    flags,
    webOrigin: WEB_ORIGIN,
    requirePermission: access.requirePermission,
  });
  const matchGrid = core.createMatchGrid({
    db,
    flags,
    requirePermission: access.requirePermission,
    requireEntitlement: entitlements.requireEntitlement,
    smallSampleThreshold: SMALL_SAMPLE_THRESHOLD,
    now,
  });
  const dataHealth = core.createDataHealth({
    db,
    flags,
    requirePermission: access.requirePermission,
    dataJobs,
    staleAfterSeconds: STALE_AFTER_SECONDS,
    now,
  });
  const filterUsage = core.createFilterUsage({
    db,
    flags,
    log,
    now,
    webOrigin: WEB_ORIGIN,
    requirePermission: access.requirePermission,
    requireEntitlement: entitlements.requireEntitlement,
    search: matchGrid.searchFirstPage,
  });
  const betaOverview = core.createBetaOverview({
    flags,
    log,
    now,
    requirePermission: access.requirePermission,
    sources: {
      ...access.betaCounts,
      appliedFilters: filterUsage.count,
      newFeedback: feedback.countNew,
      freshness: dataHealth.readFreshness,
    },
  });
  const savedFilters = core.createSavedFilters({
    db,
    flags,
    webOrigin: WEB_ORIGIN,
    requirePermission: access.requirePermission,
    requireEntitlement: entitlements.requireEntitlement,
    savedFilterLimit: SAVED_FILTER_LIMIT,
  });
  const isReady = createReadinessProbe(async () => db.$queryRaw`SELECT 1`);
  const modules = {
    access,
    entitlements,
    feedback,
    matchGrid,
    dataHealth,
    betaOverview,
    filterUsage,
    savedFilters,
  };
  const app = createApp({ flags, adminOrigin: ADMIN_ORIGIN, log, isReady, ...modules });
  return { app, db, access, entitlements, matchGrid, mails, modules };
}
