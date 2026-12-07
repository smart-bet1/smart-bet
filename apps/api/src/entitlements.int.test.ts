import { randomUUID } from "node:crypto";
import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { ACCESS_EXPIRED, AccessChangeRefused } from "@smart-bet/core";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ACCESS_UNTIL, createTestApp, NOW, WEB_ORIGIN } from "./test-access.ts";

// Access expiry end to end: a data route asks the entitlements module, which follows the user's
// access-until date on the module's clock; operator changes are audited in the same transaction.

const databaseUrl = loadConfigOrExit().databaseUrl;
let clock = NOW;
const { app, db, access, entitlements } = createTestApp({ databaseUrl, now: () => clock });
afterAll(() => db.$disconnect());
afterEach(() => {
  clock = NOW;
});

// No data route exists yet: this one stands in for every future one, declared the required way.
app.get(
  "/test/data",
  access.requirePermission("account.read"),
  entitlements.requireEntitlement("data"),
  (c) => c.json({ rows: [] }),
);

const PASSWORD = "correct horse battery";
const newEmail = () => `${randomUUID()}@example.com`;
// Sign-in is rate-limited per client address, so every request speaks from its own.
const newIp = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join(".")}`;

const get = (path: string, cookie?: string) =>
  app.request(path, {
    headers: {
      [FORWARDED_CLIENT_IP_HEADER]: newIp(),
      origin: WEB_ORIGIN,
      ...(cookie ? { cookie } : {}),
    },
  });

async function signedIn(role: "user" | "admin") {
  const email = newEmail();
  await access.createAccount({
    email,
    password: PASSWORD,
    role,
    ...(role === "user" ? { accessUntil: ACCESS_UNTIL } : {}),
  });
  const res = await app.request("/api/auth/sign-in/email", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      [FORWARDED_CLIENT_IP_HEADER]: newIp(),
      origin: WEB_ORIGIN,
    },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  const cookie = res.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  const { id } = await db.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
  return { email, id, cookie };
}

const user = await signedIn("user");
const admin = await signedIn("admin");

describe("a data route", () => {
  it("answers a user before their access-until date", async () => {
    expect((await get("/test/data", user.cookie)).status).toBe(200);
  });

  it("answers 403 ACCESS_EXPIRED from the access-until moment on", async () => {
    clock = ACCESS_UNTIL;
    const res = await get("/test/data", user.cookie);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(ACCESS_EXPIRED);
    expect(ACCESS_EXPIRED.code).toBe("ACCESS_EXPIRED");
  });

  it("refuses a user who has no access-until date", async () => {
    const other = await signedIn("user");
    await db.user.update({ where: { id: other.id }, data: { accessUntil: null } });
    expect((await get("/test/data", other.cookie)).status).toBe(403);
  });

  it("never refuses an admin, whose access never ends", async () => {
    expect((await db.user.findUniqueOrThrow({ where: { id: admin.id } })).accessUntil).toBeNull();
    clock = new Date("2100-01-01T00:00:00Z");
    expect((await get("/test/data", admin.cookie)).status).toBe(200);
  });

  it("answers 401 without a session", async () => {
    expect((await get("/test/data")).status).toBe(401);
  });
});

describe("a user's own account update", () => {
  it("cannot move their access-until date", async () => {
    const eve = await signedIn("user");
    const res = await app.request("/api/auth/update-user", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [FORWARDED_CLIENT_IP_HEADER]: newIp(),
        origin: WEB_ORIGIN,
        cookie: eve.cookie,
      },
      body: JSON.stringify({ name: "Eve", accessUntil: "2100-01-01T00:00:00.000Z" }),
    });

    expect(res.status).toBe(400);
    const stored = await db.user.findUniqueOrThrow({ where: { id: eve.id } });
    expect(stored.accessUntil).toEqual(ACCESS_UNTIL);
  });
});

describe("GET /api/me/entitlements", () => {
  it("tells a user what they may use now, also after their access ended", async () => {
    const before = await get("/api/me/entitlements", user.cookie);
    expect(before.status).toBe(200);
    expect(await before.json()).toEqual({ features: { data: true } });

    clock = ACCESS_UNTIL;
    const after = await get("/api/me/entitlements", user.cookie);
    expect(after.status).toBe(200);
    expect(await after.json()).toEqual({ features: { data: false } });
  });

  it("answers 401 without a session", async () => {
    expect((await get("/api/me/entitlements")).status).toBe(401);
  });
  it("refuses a cookie-carrying write under /api/me from another origin", async () => {
    const res = await app.request("/api/me/entitlements", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
        cookie: user.cookie,
      },
      body: "{}",
    });
    expect(res.status).toBe(403);
  });
});

describe("changing a user's access", () => {
  const auditOf = (id: string) =>
    db.auditRecord.findMany({
      where: { targetType: "user", targetId: id },
      orderBy: { at: "asc" },
      select: { action: true, actorId: true, before: true, after: true },
    });

  it("ends access now, with an audit record, and the data route refuses at once", async () => {
    const ann = await signedIn("user");
    const result = await entitlements.changeAccess({ email: ann.email, change: { kind: "end" } });

    expect(result.accessUntil).toEqual(NOW);
    expect((await get("/test/data", ann.cookie)).status).toBe(403);
    expect(await auditOf(ann.id)).toEqual([
      {
        action: "access.ended",
        actorId: null,
        before: { accessUntil: ACCESS_UNTIL.toISOString() },
        after: { accessUntil: NOW.toISOString() },
      },
    ]);
  });

  it("gives ended access back until a new date, with an audit record", async () => {
    const bob = await signedIn("user");
    await entitlements.changeAccess({ email: bob.email, change: { kind: "end" } });
    const until = new Date("2027-04-01T00:00:00Z");
    await entitlements.changeAccess({ email: bob.email, change: { kind: "until", until } });

    expect((await get("/test/data", bob.cookie)).status).toBe(200);
    expect((await auditOf(bob.id)).map((record) => record.action)).toEqual([
      "access.ended",
      "access.changed",
    ]);
    expect((await db.user.findUniqueOrThrow({ where: { id: bob.id } })).accessUntil).toEqual(until);
  });

  it("refuses to change an admin's access, writing nothing", async () => {
    await expect(
      entitlements.changeAccess({ email: admin.email, change: { kind: "end" } }),
    ).rejects.toBeInstanceOf(AccessChangeRefused);
    expect(await auditOf(admin.id)).toEqual([]);
    expect((await db.user.findUniqueOrThrow({ where: { id: admin.id } })).accessUntil).toBeNull();
  });

  describe("when the audit record cannot be written", () => {
    // Makes inserting an access audit record fail, after the user row was updated in the same
    // transaction.
    beforeAll(async () => {
      await db.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION test_fail_access_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.action LIKE 'access.%' AND EXISTS (
            SELECT 1 FROM "user" WHERE id = NEW.target_id AND email LIKE 'access-rollback-%'
          ) THEN
            RAISE EXCEPTION 'forced failure';
          END IF;
          RETURN NEW;
        END $$`);
      await db.$executeRawUnsafe(`
        CREATE OR REPLACE TRIGGER test_fail_access_audit BEFORE INSERT ON audit_record
        FOR EACH ROW EXECUTE FUNCTION test_fail_access_audit()`);
    });
    afterAll(async () => {
      await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS test_fail_access_audit ON audit_record");
      await db.$executeRawUnsafe("DROP FUNCTION IF EXISTS test_fail_access_audit()");
    });

    it.each([
      ["ending", { kind: "end" } as const],
      ["extending", { kind: "until", until: new Date("2027-04-01T00:00:00Z") } as const],
    ])("%s access changes nothing", async (_name, change) => {
      const email = `access-rollback-${randomUUID()}@example.com`;
      await access.createAccount({
        email,
        password: PASSWORD,
        role: "user",
        accessUntil: ACCESS_UNTIL,
      });

      await expect(entitlements.changeAccess({ email, change })).rejects.toThrow();

      expect((await db.user.findUniqueOrThrow({ where: { email } })).accessUntil).toEqual(
        ACCESS_UNTIL,
      );
    });
  });
});

describe("while the accounts flag is off", () => {
  const off = createTestApp({ databaseUrl, accounts: false });
  afterAll(() => off.db.$disconnect());

  it("GET /api/me/entitlements answers 404", async () => {
    const res = await off.app.request("/api/me/entitlements");
    expect(res.status).toBe(404);
  });
});
