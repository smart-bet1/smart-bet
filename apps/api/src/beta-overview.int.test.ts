import { betaOverviewSchema, flags as flagList } from "@smart-bet/contracts";
import { createFilterUsage } from "@smart-bet/core";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createFlags } from "@smart-bet/core/platform/flags";
import { captureLogs } from "@smart-bet/core/platform/logger";
import { afterAll, expect, it } from "vitest";
import { createApp } from "./app.ts";
import {
  ACCESS_UNTIL,
  ADMIN_ORIGIN,
  createAccessFixtures,
  createTestApp,
  NOW,
  newEmail,
  WEB_ORIGIN,
} from "./test-access.ts";

const databaseUrl = loadConfigOrExit().databaseUrl;
const PATH = "/api/admin/beta-overview";
const APPLY_PATH = "/api/baza/filter-applied";
let now = NOW;
const fixture = createTestApp({ databaseUrl, betaOverviewOn: true, now: () => now });
const { db } = fixture;
afterAll(() => db.$disconnect());
const { call, createSignedIn, signedIn } = await createAccessFixtures(fixture, "betaOverview");
const admin = await createSignedIn("admin");
const user = await createSignedIn("user");
const get = (cookie?: string) =>
  call(PATH, { method: "GET", origin: null, ...(cookie ? { cookie } : {}) });

it("refuses anonymous and non-admin sessions and stays hidden until both flags are on", async () => {
  expect((await get()).status).toBe(401);
  expect((await get(user.cookie)).status).toBe(403);

  const overviewOff = createTestApp({ databaseUrl });
  const accountsOff = createTestApp({ databaseUrl, betaOverviewOn: true, accounts: false });
  try {
    for (const { app } of [overviewOff, accountsOff]) {
      const response = await app.request(PATH, { headers: { cookie: admin.cookie } });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: "NOT_FOUND" });
    }
    expect(await (await overviewOff.app.request("/flags")).json()).toMatchObject({
      betaOverview: false,
    });
    expect(await (await fixture.app.request("/flags")).json()).toMatchObject({
      betaOverview: true,
    });
  } finally {
    await Promise.all([overviewOff.db.$disconnect(), accountsOff.db.$disconnect()]);
  }
});

it("guards explicit application without recording navigation, refused requests or administrators", async () => {
  const body = { teamId: crypto.randomUUID() };
  const apply = (options: Parameters<typeof call>[1] = {}) =>
    call(APPLY_PATH, { body, ...options });
  expect((await apply()).status).toBe(401);
  expect((await apply({ cookie: user.cookie, origin: ADMIN_ORIGIN })).status).toBe(403);
  expect((await apply({ cookie: user.cookie, origin: null })).status).toBe(403);
  expect((await apply({ cookie: user.cookie, contentType: "text/plain" })).status).toBe(415);
  const oversized = await apply({ cookie: user.cookie, body: { home: "2".repeat(4096) } });
  expect(oversized.status).toBe(413);
  expect(await oversized.json()).toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
  const future = await apply({
    cookie: user.cookie,
    body: { ...body, asOf: "2090-01-01T00:00:00Z" },
  });
  expect(future.status).toBe(400);
  expect(await future.json()).toMatchObject({ code: "BAD_REQUEST" });
  for (const invalid of [{}, { side: "home" }, { home: "1" }, { ...body, team: "free text" }]) {
    expect((await apply({ cookie: user.cookie, body: invalid })).status).toBe(400);
  }

  for (const options of [{ betaOverviewOn: false }, { accounts: false }, { matchGridOn: false }]) {
    const disabled = createTestApp({ databaseUrl, betaOverviewOn: true, ...options });
    try {
      const res = await disabled.app.request(APPLY_PATH, {
        method: "POST",
        headers: { cookie: user.cookie, origin: WEB_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(res.status).toBe(404);
    } finally {
      await disabled.db.$disconnect();
    }
  }

  await db.user.update({ where: { id: user.id }, data: { accessUntil: NOW } });
  try {
    const response = await apply({ cookie: user.cookie });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "ACCESS_EXPIRED" });
  } finally {
    await db.user.update({ where: { id: user.id }, data: { accessUntil: ACCESS_UNTIL } });
  }
  expect((await apply({ cookie: admin.cookie })).status).toBe(204);
  const grid = await call(`/api/matches?teamId=${body.teamId}`, {
    method: "GET",
    cookie: user.cookie,
  });
  expect(grid.status).toBe(200);
  expect(await grid.json()).toMatchObject({ rows: [] });
  expect(
    await db.bazaFilterUsage.count({ where: { accountId: { in: [user.id, admin.id] } } }),
  ).toBe(0);
});

it("returns a sanitized 500 and writes nothing when the filtered read fails", async () => {
  const flags = createFlags(flagList, { betaOverview: true, accounts: true, matchGrid: true });
  const { log, records } = captureLogs("api");
  const home = "18297.1123";
  const filterUsage = createFilterUsage({
    db,
    flags,
    log,
    webOrigin: WEB_ORIGIN,
    requirePermission: fixture.access.requirePermission,
    requireEntitlement: fixture.entitlements.requireEntitlement,
    search: async () => {
      throw new Error(`Reader error with bound value ${home}`);
    },
  });
  const app = createApp({
    ...fixture.modules,
    flags,
    adminOrigin: ADMIN_ORIGIN,
    log,
    isReady: async () => true,
    filterUsage,
  });
  const response = await app.request(APPLY_PATH, {
    method: "POST",
    headers: { cookie: user.cookie, origin: WEB_ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ home }),
  });
  expect(response.status).toBe(500);
  expect(await response.json()).toMatchObject({ code: "INTERNAL_ERROR" });
  expect(JSON.stringify(records())).not.toContain(home);
  expect(await db.bazaFilterUsage.findUnique({ where: { accountId: user.id } })).toBeNull();
});

it("records a successful zero-row read once per account without letting a late write regress it", async () => {
  const body = { teamId: crypto.randomUUID() };
  const latest = new Date(NOW.getTime() + 60_000);
  try {
    now = latest;
    const applied = await call(APPLY_PATH, { body, cookie: user.cookie });
    expect(applied.status).toBe(204);
    expect(await applied.text()).toBe("");
    expect((await call(APPLY_PATH, { body, cookie: user.cookie })).status).toBe(204);
    now = NOW;
    expect((await call(APPLY_PATH, { body: { home: "2.15" }, cookie: user.cookie })).status).toBe(
      204,
    );
    expect(await db.bazaFilterUsage.findMany({ where: { accountId: user.id } })).toEqual([
      { accountId: user.id, lastAppliedAt: latest },
    ]);
  } finally {
    now = NOW;
    await db.bazaFilterUsage.deleteMany({ where: { accountId: user.id } });
  }
});

it("counts people once within the rolling window and only live, unaccepted invites", async () => {
  // Isolate the account and invite dates from other suites using this database.
  const end = new Date("2090-01-08T00:00:00.000Z");
  const start = new Date("2090-01-01T00:00:00.000Z");
  const future = new Date(end.getTime() + 1);
  const early = new Date(start.getTime() - 1);
  const pending = newEmail("pending-");
  const expired = newEmail("expired-");
  const used = newEmail("used-");
  const superseded = newEmail("superseded-");
  const addresses = [pending, expired, used, superseded, user.email];
  const seed = (lastSignInAt: Date | null, role: "user" | "admin" = "user") => ({
    id: crypto.randomUUID(),
    email: newEmail("beta-overview-"),
    name: "",
    role,
    lastSignInAt,
  });
  const seeds = [seed(start), seed(early), seed(future), seed(end, "admin"), seed(null)];
  const usage = seeds.flatMap(({ id: accountId, lastSignInAt: lastAppliedAt }) =>
    lastAppliedAt ? [{ accountId, lastAppliedAt }] : [],
  );

  // Obtain two actual sessions for the same account; neither event nor session count is the metric.
  const cookie = await signedIn(user.email);
  expect(cookie).not.toBe(user.cookie);
  try {
    await db.user.createMany({ data: seeds });
    await db.bazaFilterUsage.createMany({
      data: [...usage, { accountId: user.id, lastAppliedAt: end }],
    });
    await db.user.update({ where: { id: user.id }, data: { lastSignInAt: end } });
    await db.invite.createMany({
      data: [
        { email: pending, expiresAt: future, createdAt: end },
        { email: pending, expiresAt: future, createdAt: start },
        { email: expired, expiresAt: end },
        { email: used, expiresAt: future, usedAt: start },
        { email: user.email, expiresAt: future },
        { email: superseded, expiresAt: future, createdAt: start },
        { email: superseded, expiresAt: end, createdAt: end },
      ].map((invite) => ({ ...invite, role: "user", tokenHash: crypto.randomUUID() })),
    });
    now = end;
    const response = await get(admin.cookie);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(betaOverviewSchema.parse(body)).toEqual(body);
    expect(body).toMatchObject({
      signedIn: { status: "available", value: 2 },
      appliedFilters: { status: "available", value: 2 },
      pendingInvites: { status: "available", value: 3 },
      newFeedback: { status: "available", value: expect.any(Number) },
      freshness: { status: "available", value: { stale: true } },
    });
  } finally {
    now = NOW;
    await db.invite.deleteMany({
      where: { email: { in: addresses }, expiresAt: { gte: end } },
    });
    await db.user.deleteMany({ where: { id: { in: seeds.map(({ id }) => id) } } });
    await db.bazaFilterUsage.deleteMany({ where: { accountId: user.id } });
    await db.user.update({ where: { id: user.id }, data: { lastSignInAt: NOW } });
  }
});
