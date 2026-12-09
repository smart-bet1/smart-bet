import { randomUUID } from "node:crypto";
import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { hasPermission, INVITE_INVALID, routePolicy } from "@smart-bet/core";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { captureLogs } from "@smart-bet/core/platform/logger";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACCESS_UNTIL, ADMIN_ORIGIN, createTestApp, NOW, WEB_ORIGIN } from "./test-access.ts";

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
  /** What a proxy in front of the API might have appended; the API must ignore it. */
  forwardedFor?: string;
};

/** The origin a frontend sends: admin's for /api/admin/*, web's for the rest. */
const originFor = (path: string) => (path.startsWith("/api/admin/") ? ADMIN_ORIGIN : WEB_ORIGIN);

const call = (
  path: string,
  {
    ip = newIp(),
    cookie,
    body,
    method = "POST",
    origin = originFor(path),
    contentType = "application/json",
    forwardedFor,
  }: Call = {},
) =>
  app.request(path, {
    method,
    headers: {
      "content-type": contentType,
      [FORWARDED_CLIENT_IP_HEADER]: ip,
      ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}),
      // Better Auth checks the origin of every request that carries cookies.
      origin,
      ...(cookie ? { cookie } : {}),
    },
    // A string is sent as it is, so a test can send malformed JSON.
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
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

/** The last day of access an admin enters; access ends at the start of ACCESS_UNTIL (UTC). */
const ACCESS_UNTIL_DATE = "2026-12-31";

/** Invites through the admin route and returns the token from the emailed link. */
const inviteAs = async (adminCookie: string, email: string) => {
  const res = await call("/api/admin/invites", {
    cookie: adminCookie,
    body: { email, accessUntil: ACCESS_UNTIL_DATE },
  });
  expect(res.status).toBe(201);
  const mail = mails.findLast((m) => m.to === email);
  const token = new URL(mail?.text.match(/https?:\/\/\S+/)?.[0] ?? "").searchParams.get("token");
  expect(token).toBeTruthy();
  return token ?? "";
};

const expectUnusedInvite = async (email: string) => {
  const invite = await db.invite.findFirstOrThrow({ where: { email } });
  expect(invite.usedAt).toBeNull();
  expect(
    await db.auditRecord.count({ where: { targetId: invite.id, action: "invite.used" } }),
  ).toBe(0);
};

const adminEmail = newEmail();
const userEmail = newEmail();
await access.createAccount({ email: adminEmail, password: PASSWORD, role: "admin" });
await access.createAccount({
  email: userEmail,
  password: PASSWORD,
  role: "user",
  accessUntil: ACCESS_UNTIL,
});
const operatorSessions = await db.session.count({
  where: { user: { email: { in: [adminEmail, userEmail] } } },
});
const adminCookie = await sessionCookie(adminEmail);
const userCookie = await sessionCookie(userEmail);

describe("the operator commands", () => {
  it("create unverified accounts and leave no session behind", async () => {
    const accounts = await db.user.findMany({
      where: { email: { in: [adminEmail, userEmail] } },
      select: { emailVerified: true },
    });
    expect(accounts).toEqual([{ emailVerified: false }, { emailVerified: false }]);
    expect(operatorSessions).toBe(0);
  });

  it("refuse to create an account for an address that already has one, before inviting", async () => {
    const invitesBefore = await db.invite.count({ where: { email: userEmail } });
    await expect(
      access.createAccount({ email: userEmail.toUpperCase(), password: PASSWORD, role: "admin" }),
    ).rejects.toThrow(/already has an account/);
    expect(await db.invite.count({ where: { email: userEmail } })).toBe(invitesBefore);
  });

  it("invite by email: the link works, the invite is audited with no actor", async () => {
    const email = newEmail();
    await access.inviteUser({ email, accessUntil: ACCESS_UNTIL });

    const mail = mails.findLast((m) => m.to === email);
    const token = new URL(mail?.text.match(/https?:\/\/\S+/)?.[0] ?? "").searchParams.get("token");
    const invite = await db.invite.findFirstOrThrow({ where: { email } });
    expect(invite.role).toBe("user");
    expect(
      await db.auditRecord.findMany({
        where: { targetId: invite.id },
        select: { action: true, actorId: true },
      }),
    ).toEqual([{ action: "invite.created", actorId: null }]);
    expect((await signUp(email, token ?? "")).status).toBe(200);
  });

  it("create an admin with no access-until date, and refuse one with a date", async () => {
    const email = newEmail();
    await access.createAccount({ email, password: PASSWORD, role: "admin" });
    expect((await db.user.findUniqueOrThrow({ where: { email } })).accessUntil).toBeNull();

    await expect(
      access.createAccount({
        email: newEmail(),
        password: PASSWORD,
        role: "admin",
        accessUntil: ACCESS_UNTIL,
      }),
    ).rejects.toThrow(/never ends/);
  });

  it("refuse to invite a user without an access-until date, writing nothing", async () => {
    const email = newEmail();
    await expect(access.createAccount({ email, password: PASSWORD, role: "user" })).rejects.toThrow(
      /needs an access-until date/,
    );
    expect(await db.invite.count({ where: { email } })).toBe(0);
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
    const invitedEmail = newEmail();
    const token = await inviteAs(adminCookie, invitedEmail);
    const email = newEmail();
    const res = await signUp(email, token);
    expect(res.status).toBe(403);
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
    await expectUnusedInvite(invitedEmail);
  });

  it("creates a verified user with a valid invite, signs them in, and records the redemption", async () => {
    const email = newEmail();
    const token = await inviteAs(adminCookie, email);

    const res = await signUp(email, token);
    expect(res.status).toBe(200);
    expect(cookieFrom(res)).toMatch(/session_token=/);

    const user = await db.user.findUniqueOrThrow({ where: { email } });
    expect(user.role).toBe("user");
    expect(user.emailVerified).toBe(true);
    const invite = await db.invite.findFirstOrThrow({ where: { email } });
    expect(invite.usedAt).not.toBeNull();
    const audit = await db.auditRecord.findMany({ where: { targetId: invite.id } });
    expect(audit.map((record) => record.action).sort()).toEqual(["invite.created", "invite.used"]);
  });

  it("gives the account the invite's access-until date, and audits it on both records", async () => {
    const email = newEmail();
    const token = await inviteAs(adminCookie, email);
    const invite = await db.invite.findFirstOrThrow({ where: { email } });
    // "2026-12-31" means access through that whole UTC day.
    expect(invite.accessUntil).toEqual(new Date("2027-01-01T00:00:00Z"));

    expect((await signUp(email, token)).status).toBe(200);

    const user = await db.user.findUniqueOrThrow({ where: { email } });
    expect(user.accessUntil).toEqual(invite.accessUntil);
    const audit = await db.auditRecord.findMany({
      where: { targetId: invite.id },
      orderBy: { at: "asc" },
    });
    for (const record of audit)
      expect(record.after).toMatchObject({ accessUntil: "2027-01-01T00:00:00.000Z" });
  });

  it("creates one account and one invite.used record from two simultaneous sign-ups with one invite", async () => {
    const email = newEmail();
    const token = await inviteAs(adminCookie, email);

    const results = await Promise.all([signUp(email, token), signUp(email, token)]);

    expect(results.filter((res) => res.status === 200)).toHaveLength(1);
    expect(await db.user.count({ where: { email } })).toBe(1);
    const invite = await db.invite.findFirstOrThrow({ where: { email } });
    expect(
      await db.auditRecord.count({ where: { targetId: invite.id, action: "invite.used" } }),
    ).toBe(1);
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
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
    await expectUnusedInvite(email);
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

  // A read carries no body.
  const bodyFor = (method: string) => (method === "GET" ? {} : { body: {} });

  it.each(adminRoutes)("$method $path answers 403 to a user", async ({ method, path }) => {
    const res = await call(path, { method, cookie: userCookie, ...bodyFor(method) });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: "FORBIDDEN", message: "Not allowed" });
  });

  it.each(adminRoutes)("$method $path answers 401 without a session", async ({ method, path }) => {
    const res = await call(path, { method, ...bodyFor(method) });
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

  it("rejects malformed JSON in the standard error shape", async () => {
    const res = await call("/api/admin/invites", { cookie: adminCookie, body: "{" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "BAD_REQUEST", message: expect.any(String) });
  });

  it.each([
    ["missing", {}],
    ["not a date", { accessUntil: "31.12.2026" }],
    ["a timestamp", { accessUntil: "2026-12-31T23:59:59Z" }],
  ])("refuses an invite whose access-until date is %s, writing nothing", async (_name, extra) => {
    const email = newEmail();
    const res = await call("/api/admin/invites", {
      cookie: adminCookie,
      body: { email, ...extra },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "BAD_REQUEST",
      details: { accessUntil: expect.any(Array) },
    });
    expect(await db.invite.count({ where: { email } })).toBe(0);
  });

  it("refuses an access-until date that has passed, writing nothing", async () => {
    const email = newEmail();
    // NOW is 2026-12-07 12:00 UTC: the 6th has ended, the 7th has not.
    const past = await call("/api/admin/invites", {
      cookie: adminCookie,
      body: { email, accessUntil: "2026-12-06" },
    });
    expect(past.status).toBe(400);
    expect(await past.json()).toMatchObject({ code: "ACCESS_UNTIL_INVALID" });
    expect(await db.invite.count({ where: { email } })).toBe(0);

    const today = await call("/api/admin/invites", {
      cookie: adminCookie,
      body: { email, accessUntil: "2026-12-07" },
    });
    expect(today.status).toBe(201);
    expect(await today.json()).toMatchObject({ accessUntil: "2026-12-08T00:00:00.000Z" });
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

  it("counts per client even when a proxy appended the same x-forwarded-for to all", async () => {
    // Behind a proxy that appends, every request would carry the proxy's address last.
    const forwardedFor = "198.51.100.1, 10.0.0.1";
    const first = newIp();
    for (let i = 0; i < 4; i++)
      await call("/api/auth/sign-in/email", {
        ip: first,
        forwardedFor,
        body: { email: userEmail, password: "wrong-password" },
      });
    const other = await call("/api/auth/sign-in/email", {
      forwardedFor,
      body: { email: userEmail, password: "wrong-password" },
    });

    expect(other.status).toBe(401);
  });

  it("does not limit session reads, which web and admin make on every render", async () => {
    const ip = newIp();
    const statuses = new Set<number>();
    // More than the general rule's 100 requests per 10 s from one address.
    for (let i = 0; i < 150; i++)
      statuses.add(
        (await call("/api/auth/get-session", { ip, method: "GET", cookie: userCookie })).status,
      );

    expect([...statuses]).toEqual([200]);
    // Not counted at all, so page renders from one address do not queue on one counter row.
    expect(await db.rateLimit.count({ where: { key: `${ip}|/get-session` } })).toBe(0);
  });

  it("keeps its counters in the database", async () => {
    expect(await db.rateLimit.count()).toBeGreaterThan(0);
  });
});

describe("password reset", () => {
  it("emails a link whose token sets a new password", async () => {
    const email = newEmail();
    await access.createAccount({
      email,
      password: PASSWORD,
      role: "user",
      accessUntil: ACCESS_UNTIL,
    });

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

  it("keeps the token out of the logs when Better Auth's own link path is opened", async () => {
    const logs = captureLogs("api");
    const logged = createTestApp({ databaseUrl, log: logs.log });
    try {
      const token = `tok${randomUUID().replaceAll("-", "")}`;
      const res = await logged.app.request(
        `/api/auth/reset-password/${token}?callbackURL=${WEB_ORIGIN}/x`,
      );

      // Better Auth handled it: an unknown token redirects with an error.
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toContain("error=INVALID_TOKEN");

      expect(logs.records()).toContainEqual(
        expect.objectContaining({ path: "/api/auth/reset-password/[Redacted]" }),
      );
      expect(logs.lines().join("")).not.toContain(token);
    } finally {
      await logged.db.$disconnect();
    }
  });
});

describe("sign-out from all devices", () => {
  it("ends every session of the user", async () => {
    const email = newEmail();
    await access.createAccount({
      email,
      password: PASSWORD,
      role: "user",
      accessUntil: ACCESS_UNTIL,
    });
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

  it.each([
    ["POST", "/api/auth/sign-in/email"],
    ["POST", "/api/admin/invites"],
    ["GET", "/api/admin/me"],
  ])("%s %s answers 404", async (method, path) => {
    const res = await off.app.request(path, { method });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: "NOT_FOUND", message: "Not found" });
  });
});
