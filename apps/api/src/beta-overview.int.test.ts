import { betaOverviewSchema } from "@smart-bet/contracts";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { afterAll, expect, it } from "vitest";
import { createAccessFixtures, createTestApp, NOW, newEmail } from "./test-access.ts";

const databaseUrl = loadConfigOrExit().databaseUrl;
const PATH = "/api/admin/beta-overview";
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

  // Obtain two actual sessions for the same account; neither event nor session count is the metric.
  const cookie = await signedIn(user.email);
  expect(cookie).not.toBe(user.cookie);
  try {
    await db.user.createMany({ data: seeds });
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
    await db.user.update({ where: { id: user.id }, data: { lastSignInAt: NOW } });
  }
});
