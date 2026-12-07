import { randomUUID } from "node:crypto";
import { hasPermission, INVITE_INVALID, routePolicy } from "@smart-bet/core";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, NOW, WEB_ORIGIN } from "./test-access.ts";

const databaseUrl = loadConfigOrExit().databaseUrl;
const { app, db, access, mails } = createTestApp({ databaseUrl });
afterAll(() => db.$disconnect());

const PASSWORD = "correct horse battery";

// Rate limits count per client IP and path, so each test speaks from its own address.
const newIp = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join(".")}`;
const newEmail = () => `${randomUUID()}@example.com`;

type Call = {
  ip?: string;
  cookie?: string;
  body?: unknown;
  method?: string;
  origin?: string;
  contentType?: string;
};

const call = (
  path: string,
  {
    ip = newIp(),
    cookie,
    body,
    method = "POST",
    origin = WEB_ORIGIN,
    contentType = "application/json",
  }: Call = {},
) =>
  app.request(path, {
    method,
    headers: {
      "content-type": contentType,
      "x-forwarded-for": ip,
      // Better Auth checks the origin of every request that carries cookies.
      origin,
      ...(cookie ? { cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const cookieFrom = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");

const signUp = (email: string, inviteToken?: string, ip?: string) =>
  call("/api/auth/sign-up/email", {
    ...(ip ? { ip } : {}),
    body: { email, password: PASSWORD, name: "", ...(inviteToken ? { inviteToken } : {}) },
  });

const signIn = async (email: string, password = PASSWORD, ip?: string) =>
  call("/api/auth/sign-in/email", { ...(ip ? { ip } : {}), body: { email, password } });

const sessionCookie = async (email: string) => {
  const res = await signIn(email);
  expect(res.status).toBe(200);
  return cookieFrom(res);
};

/** Invites through the admin route and returns the token from the emailed link. */
const inviteAs = async (adminCookie: string, email: string) => {
  const res = await call("/api/admin/invites", { cookie: adminCookie, body: { email } });
  expect(res.status).toBe(201);
  const mail = mails.findLast((m) => m.to === email);
  const token = new URL(mail?.text.match(/https?:\/\/\S+/)?.[0] ?? "").searchParams.get("token");
  expect(token).toBeTruthy();
  return token ?? "";
};

const adminEmail = newEmail();
const userEmail = newEmail();
await access.createAccount({ email: adminEmail, password: PASSWORD, role: "admin" });
await access.createAccount({ email: userEmail, password: PASSWORD, role: "user" });
const operatorSessions = await db.session.count({
  where: { user: { email: { in: [adminEmail, userEmail] } } },
});
const adminCookie = await sessionCookie(adminEmail);
const userCookie = await sessionCookie(userEmail);

describe("the operator command", () => {
  it("leaves no session behind", () => {
    expect(operatorSessions).toBe(0);
  });
});

describe("registration needs a valid invite", () => {
  it("fails without an invite and creates no user", async () => {
    const email = newEmail();
    const res = await signUp(email);

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: INVITE_INVALID.code });
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
  });

  it("fails with an unknown token", async () => {
    const res = await signUp(newEmail(), "not-a-real-token");
    expect(res.status).toBe(403);
  });

  it("fails for an address other than the invited one", async () => {
    const token = await inviteAs(adminCookie, newEmail());
    const res = await signUp(newEmail(), token);
    expect(res.status).toBe(403);
  });

  it("succeeds once with a valid invite: signed in, role user, invite used and audited", async () => {
    const email = newEmail();
    const token = await inviteAs(adminCookie, email);

    const res = await signUp(email, token);
    expect(res.status).toBe(200);
    expect(cookieFrom(res)).toMatch(/session_token=/);

    const user = await db.user.findUniqueOrThrow({ where: { email } });
    expect(user.role).toBe("user");
    const invite = await db.invite.findFirstOrThrow({ where: { email } });
    expect(invite.usedAt).not.toBeNull();
    const audit = await db.auditRecord.findMany({ where: { targetId: invite.id } });
    expect(audit.map((record) => record.action).sort()).toEqual(["invite.created", "invite.used"]);
  });

  it("fails with a used invite", async () => {
    const email = newEmail();
    const token = await inviteAs(adminCookie, email);
    await db.invite.updateMany({ where: { email }, data: { usedAt: new Date() } });

    const res = await signUp(email, token);
    expect(res.status).toBe(403);
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
  });

  it("fails with an expired invite", async () => {
    const email = newEmail();
    const token = await inviteAs(adminCookie, email);
    // The invite clock is fixed at NOW; an invite expiring at that moment is expired.
    await db.invite.updateMany({ where: { email }, data: { expiresAt: NOW } });

    const res = await signUp(email, token);
    expect(res.status).toBe(403);
  });

  it("does not reveal whether an address has an account", async () => {
    const res = await signUp(userEmail);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: INVITE_INVALID.code });

    const otherInvite = await inviteAs(adminCookie, newEmail());
    const withOtherInvite = await signUp(userEmail, otherInvite);
    expect(withOtherInvite.status).toBe(403);
    expect(await withOtherInvite.json()).toMatchObject({ code: INVITE_INVALID.code });
  });

  it("does not let the sign-up body choose a role", async () => {
    const email = newEmail();
    const token = await inviteAs(adminCookie, email);
    const res = await call("/api/auth/sign-up/email", {
      body: { email, password: PASSWORD, name: "", inviteToken: token, role: "admin" },
    });

    // The invite decides the role; a role in the body is ignored.
    expect(res.status).toBe(200);
    expect((await db.user.findUniqueOrThrow({ where: { email } })).role).toBe("user");
  });
});

describe("an account that fails to be created", () => {
  // Makes the credentials insert fail for these addresses, after the user row is written in the
  // same sign-up transaction.
  beforeAll(async () => {
    await db.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION test_fail_account() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (SELECT 1 FROM "user" WHERE id = NEW.user_id AND email LIKE 'rollback-%') THEN
          RAISE EXCEPTION 'forced failure';
        END IF;
        RETURN NEW;
      END $$`);
    await db.$executeRawUnsafe(`
      CREATE OR REPLACE TRIGGER test_fail_account BEFORE INSERT ON account
      FOR EACH ROW EXECUTE FUNCTION test_fail_account()`);
  });
  afterAll(async () => {
    await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS test_fail_account ON account");
    await db.$executeRawUnsafe("DROP FUNCTION IF EXISTS test_fail_account()");
  });

  it("leaves the invite unused and unaudited", async () => {
    const email = `rollback-${randomUUID()}@example.com`;
    const token = await inviteAs(adminCookie, email);

    const res = await signUp(email, token);
    expect(res.status).toBeGreaterThanOrEqual(400);

    expect(await db.user.findUnique({ where: { email } })).toBeNull();
    const invite = await db.invite.findFirstOrThrow({ where: { email } });
    expect(invite.usedAt).toBeNull();
    const audit = await db.auditRecord.findMany({ where: { targetId: invite.id } });
    expect(audit.map((record) => record.action)).toEqual(["invite.created"]);
  });
});

describe("admin routes", () => {
  // Every route whose permission the user role lacks, read from the app's own route table.
  const adminRoutes = app.routes.flatMap((route) => {
    const policy = routePolicy(route.handler);
    return policy?.kind === "permission" && !hasPermission("user", policy.permission)
      ? [{ method: route.method, path: route.path.replace(/:\w+/g, "x") }]
      : [];
  });

  it("exist", () => {
    expect(adminRoutes.length).toBeGreaterThan(0);
  });

  it.each(adminRoutes)("$method $path answers 403 to a user", async ({ method, path }) => {
    const res = await call(path, { method, cookie: userCookie, body: {} });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: "FORBIDDEN", message: "Not allowed" });
  });

  it.each(adminRoutes)("$method $path answers 401 without a session", async ({ method, path }) => {
    const res = await call(path, { method, body: {} });
    expect(res.status).toBe(401);
  });

  it("refuses a write from another origin", async () => {
    const res = await call("/api/admin/invites", {
      cookie: adminCookie,
      origin: "https://evil.example",
      body: { email: newEmail() },
    });
    expect(res.status).toBe(403);
  });

  it("refuses a body that is not JSON", async () => {
    const res = await call("/api/admin/invites", {
      cookie: adminCookie,
      contentType: "text/plain",
      body: { email: newEmail() },
    });
    expect(res.status).toBe(415);
  });

  it("rejects an invalid invite body in the standard error shape", async () => {
    const res = await call("/api/admin/invites", { cookie: adminCookie, body: { email: "x" } });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("rate limiting", () => {
  it("stops brute-force sign-in attempts", async () => {
    const ip = newIp();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++)
      statuses.push((await signIn(userEmail, "wrong-password", ip)).status);

    expect(statuses).toEqual([401, 401, 401, 429]);
    // Even the right password is refused until the window passes.
    expect((await signIn(userEmail, PASSWORD, ip)).status).toBe(429);
  });

  it("limits password reset requests", async () => {
    const ip = newIp();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++)
      statuses.push(
        (await call("/api/auth/request-password-reset", { ip, body: { email: newEmail() } }))
          .status,
      );

    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  it("limits invite sign-ups", async () => {
    const ip = newIp();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await signUp(newEmail(), "guess", ip)).status);

    expect(statuses).toEqual([403, 403, 403, 429]);
  });

  it("keeps its counters in the database", async () => {
    expect(await db.rateLimit.count()).toBeGreaterThan(0);
  });
});

describe("password reset", () => {
  it("emails a link whose token sets a new password", async () => {
    const email = newEmail();
    await access.createAccount({ email, password: PASSWORD, role: "user" });

    expect((await call("/api/auth/request-password-reset", { body: { email } })).status).toBe(200);
    const link = mails.findLast((m) => m.to === email)?.text.match(/https?:\/\/\S+/)?.[0] ?? "";
    expect(link.startsWith(`${WEB_ORIGIN}/reset-password?token=`)).toBe(true);
    const token = new URL(link).searchParams.get("token");

    const before = await sessionCookie(email);
    const newPassword = "another long password";
    const reset = await call("/api/auth/reset-password", { body: { token, newPassword } });
    expect(reset.status).toBe(200);

    // A session from before the reset has ended.
    const old = await call("/api/auth/get-session", { method: "GET", cookie: before });
    expect(await old.json()).toBeNull();
    expect((await signIn(email, PASSWORD)).status).toBe(401);
    expect((await signIn(email, newPassword)).status).toBe(200);
  });
});

describe("sign-out from all devices", () => {
  it("ends every session of the user", async () => {
    const email = newEmail();
    await access.createAccount({ email, password: PASSWORD, role: "user" });
    const laptop = await sessionCookie(email);
    const phone = await sessionCookie(email);

    const revoke = await call("/api/auth/revoke-sessions", { cookie: laptop, body: {} });
    expect(revoke.status).toBe(200);

    const session = await call("/api/auth/get-session", { method: "GET", cookie: phone });
    expect(await session.json()).toBeNull();
  });
});

describe("while the accounts flag is off", () => {
  const off = createTestApp({ databaseUrl, accounts: false });
  afterAll(() => off.db.$disconnect());

  it.each(["/api/auth/sign-in/email", "/api/admin/invites"])("%s answers 404", async (path) => {
    const res = await off.app.request(path, { method: "POST" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: "NOT_FOUND", message: "Not found" });
  });
});
