import { randomUUID } from "node:crypto";
import {
  type AdminUser,
  FORWARDED_CLIENT_IP_HEADER,
  usersCursor,
  usersPageSchema,
} from "@smart-bet/contracts";
import { USER_BLOCKED } from "@smart-bet/core";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACCESS_UNTIL, ADMIN_ORIGIN, createTestApp, NOW } from "./test-access.ts";

// The admin users screen's API: the list of accounts and pending invites, resending an
// invite, and changing a user's access, each audited in the same transaction as the change.

const databaseUrl = loadConfigOrExit().databaseUrl;
const { app, db, access, mails } = createTestApp({ databaseUrl });
afterAll(() => db.$disconnect());

const PASSWORD = "correct horse battery";
const newEmail = (prefix = "") => `${prefix}${randomUUID()}@example.com`;
// Sign-in is rate-limited per client address, so every request speaks from its own.
const newIp = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join(".")}`;

type Call = { method?: string; cookie?: string; body?: unknown };

const call = (path: string, { method = "POST", cookie, body }: Call = {}) =>
  app.request(path, {
    method,
    headers: {
      "content-type": "application/json",
      [FORWARDED_CLIENT_IP_HEADER]: newIp(),
      origin: ADMIN_ORIGIN,
      ...(cookie ? { cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function signedIn(email: string) {
  const res = await call("/api/auth/sign-in/email", { body: { email, password: PASSWORD } });
  expect(res.status).toBe(200);
  return res.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
}

const adminEmail = newEmail();
const admin = await access.createAccount({ email: adminEmail, password: PASSWORD, role: "admin" });
const adminCookie = await signedIn(adminEmail);

const tokenMailedTo = (email: string) => {
  const mail = mails.findLast((m) => m.to === email);
  return new URL(mail?.text.match(/https?:\/\/\S+/)?.[0] ?? "").searchParams.get("token") ?? "";
};

/** Invites through the admin route; returns the invite's ID and the mailed token. */
async function invite(email: string) {
  const res = await call("/api/admin/invites", {
    cookie: adminCookie,
    body: { email, accessUntil: "2026-12-31" },
  });
  expect(res.status).toBe(201);
  const { id } = (await res.json()) as { id: string };
  return { id, token: tokenMailedTo(email) };
}

const signUp = (email: string, inviteToken: string) =>
  call("/api/auth/sign-up/email", { body: { email, password: PASSWORD, name: "", inviteToken } });

async function page(query = ""): Promise<{ users: AdminUser[]; nextCursor: string | null }> {
  const res = await call(`/api/admin/users${query}`, { method: "GET", cookie: adminCookie });
  expect(res.status).toBe(200);
  return usersPageSchema.parse(await res.json());
}

/** Walks pages from the start until every one of `ids` was seen; returns what was seen. */
async function walk(ids: string[], limit: number) {
  const seen: AdminUser[] = [];
  let cursor: string | null = null;
  for (let pages = 0; pages < 100; pages++) {
    const result = await page(`?limit=${limit}${cursor ? `&cursor=${cursor}` : ""}`);
    expect(result.users.length).toBeLessThanOrEqual(limit);
    seen.push(...result.users);
    cursor = result.nextCursor;
    if (!cursor || ids.every((id) => seen.some((row) => row.id === id))) break;
  }
  return seen;
}

const auditOf = (targetId: string) =>
  db.auditRecord.findMany({
    where: { targetId },
    orderBy: { at: "asc" },
    select: { action: true, actorId: true, before: true, after: true },
  });

describe("GET /api/admin/users", () => {
  it("lists accounts and pending invites with their status and inviter", async () => {
    const pendingEmail = newEmail();
    const pending = await invite(pendingEmail);
    const joinedEmail = newEmail();
    expect((await signUp(joinedEmail, (await invite(joinedEmail)).token)).status).toBe(200);
    const endedEmail = newEmail();
    await access.createAccount({
      email: endedEmail,
      password: PASSWORD,
      role: "user",
      accessUntil: ACCESS_UNTIL,
    });
    await db.user.update({ where: { email: endedEmail }, data: { accessUntil: NOW } });
    const joined = await db.user.findUniqueOrThrow({ where: { email: joinedEmail } });
    const ended = await db.user.findUniqueOrThrow({ where: { email: endedEmail } });

    const rows = await walk([pending.id, joined.id, ended.id, admin.id], 50);
    const row = (id: string) => rows.find((r) => r.id === id);

    expect(row(pending.id)).toEqual({
      id: pending.id,
      email: pendingEmail,
      role: "user",
      accessUntil: "2027-01-01T00:00:00.000Z",
      status: "invited",
      invitedBy: adminEmail,
      // NOW plus the invite lifetime: the test app's clock is fixed.
      expiresAt: "2026-12-14T12:00:00.000Z",
      createdAt: expect.any(String),
      blockedAt: null,
      lastSignInAt: null,
    });
    expect(row(joined.id)).toMatchObject({
      email: joinedEmail,
      status: "active",
      invitedBy: adminEmail,
      accessUntil: "2027-01-01T00:00:00.000Z",
    });
    // The operator command invited them, so no admin is named.
    expect(row(ended.id)).toMatchObject({
      status: "accessEnded",
      invitedBy: null,
      accessUntil: NOW.toISOString(),
    });
    expect(row(admin.id)).toMatchObject({
      role: "admin",
      status: "active",
      accessUntil: null,
      expiresAt: null,
    });
    // The used invite is not listed apart from its account.
    expect(rows.filter((r) => r.email === joinedEmail)).toHaveLength(1);
  });

  it("calls an invite whose link has expired expired", async () => {
    const id = randomUUID();
    const expiresAt = new Date(NOW.getTime() - 1);
    await db.invite.create({
      data: { id, email: newEmail(), role: "user", tokenHash: randomUUID(), expiresAt },
    });
    const rows = await walk([id], 50);
    expect(rows.find((r) => r.id === id)).toMatchObject({
      status: "expired",
      expiresAt: expiresAt.toISOString(),
    });
  });

  it("lists only an address's newest unused invite", async () => {
    const email = newEmail();
    const createdAt = new Date(Date.UTC(2002, 0, 1) + Math.floor(Math.random() * 1e10));
    // Two unused invites to one address, as left from before older ones were revoked.
    const [older, newer] = [randomUUID(), randomUUID()];
    await db.invite.createMany({
      data: [older, newer].map((id, i) => ({
        id,
        email,
        role: "user" as const,
        tokenHash: randomUUID(),
        expiresAt: NOW,
        createdAt: new Date(createdAt.getTime() + i),
      })),
    });
    const start = usersCursor({
      createdAt: new Date(createdAt.getTime() + 2).toISOString(),
      id: "0",
    });
    const { users } = await page(`?limit=5&cursor=${start}`);
    expect(users.filter((r) => r.email === email).map((r) => r.id)).toEqual([newer]);
  });

  it("pages newest first, every row once, unmoved by rows added meanwhile", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await invite(newEmail())).id);

    const first = await page("?limit=2");
    // Added after the first page: newer than every cursor, so it never shows on later pages.
    const late = await invite(newEmail());
    const fromStart = await walk(ids, 2);
    const after: AdminUser[] = [...first.users];
    let cursor = first.nextCursor;
    while (cursor && !ids.every((id) => after.some((r) => r.id === id))) {
      const next = await page(`?limit=2&cursor=${cursor}`);
      after.push(...next.users);
      cursor = next.nextCursor;
    }

    const keys = after.map((r) => `${r.createdAt}_${r.id}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort().reverse()).toEqual(keys);
    expect(after.some((r) => r.id === late.id)).toBe(false);
    const mine = after.filter((r) => ids.includes(r.id)).map((r) => r.id);
    expect(mine).toEqual([...ids].reverse());
    expect(fromStart.some((r) => r.id === late.id)).toBe(true);
  });

  it("orders rows created at the same moment by ID, byte by byte, across pages", async () => {
    // A moment no other test uses: these rows are alone there.
    const at = new Date(Date.UTC(2001, 0, 1) + Math.floor(Math.random() * 1e10));
    const suffix = randomUUID().replaceAll("-", "").slice(0, 20);
    // Better Auth-style IDs whose order depends on the collation: in a locale collation "a" sorts
    // before "B", in byte order after it.
    const userIds = ["Z", "a", "B", "b"].map((first) => `${first}${suffix}`);
    await db.user.createMany({
      data: userIds.map((id) => ({
        id,
        name: "",
        email: newEmail(),
        role: "user" as const,
        accessUntil: ACCESS_UNTIL,
        createdAt: at,
      })),
    });
    // More invites than a page reads (limit + 1), so each branch's own order and limit decide.
    const inviteIds = Array.from({ length: 5 }, () => randomUUID());
    await db.invite.createMany({
      data: inviteIds.map((id) => ({
        id,
        email: newEmail(),
        role: "user" as const,
        tokenHash: randomUUID(),
        expiresAt: at,
        createdAt: at,
      })),
    });
    const start = usersCursor({ createdAt: new Date(at.getTime() + 1).toISOString(), id: "0" });

    const seen: string[] = [];
    let cursor: string | null = start;
    while (cursor && seen.length < 9) {
      const next = await page(`?limit=2&cursor=${cursor}`);
      seen.push(...next.users.map((r) => r.id));
      cursor = next.nextCursor;
    }

    // Plain sort() compares UTF-16 code units: byte order for these ASCII IDs.
    expect(seen.slice(0, 9)).toEqual([...userIds, ...inviteIds].sort().reverse());
  });

  it.each(["?cursor=nope", "?limit=0", "?limit=101", "?limit=x"])(
    "refuses %s in the standard error shape",
    async (query) => {
      const res = await call(`/api/admin/users${query}`, { method: "GET", cookie: adminCookie });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "BAD_REQUEST" });
    },
  );
});

describe("POST /api/admin/invites/{id}/resend", () => {
  const resend = (id: string, accessUntil = "2027-02-28") =>
    call(`/api/admin/invites/${id}/resend`, { cookie: adminCookie, body: { accessUntil } });

  it("mails a new link with the new last day, audits it, and the old link stops working", async () => {
    const email = newEmail();
    const { id, token: old } = await invite(email);

    const res = await resend(id);
    expect(res.status).toBe(200);
    // NOW plus the invite lifetime: the test app's clock is fixed.
    const expiresAt = "2026-12-14T12:00:00.000Z";
    const accessUntil = "2027-03-01T00:00:00.000Z";
    expect(await res.json()).toEqual({ id, email, expiresAt, accessUntil });
    expect(await db.invite.findUniqueOrThrow({ where: { id } })).toMatchObject({
      expiresAt: new Date(expiresAt),
      accessUntil: new Date(accessUntil),
    });
    const fresh = tokenMailedTo(email);
    expect(fresh).not.toBe(old);
    expect(await auditOf(id)).toEqual([
      expect.objectContaining({ action: "invite.created" }),
      {
        action: "invite.resent",
        actorId: admin.id,
        before: { expiresAt, accessUntil: "2027-01-01T00:00:00.000Z" },
        after: { expiresAt, accessUntil },
      },
    ]);

    expect((await signUp(email, old)).status).not.toBe(200);
    expect((await signUp(email, fresh)).status).toBe(200);
    // Used now: it cannot be sent again.
    const again = await resend(id);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: "INVITE_USED" });
  });

  it("refuses a last day that has passed, and a missing one, writing nothing", async () => {
    const { id } = await invite(newEmail());
    const past = await resend(id, "2026-12-06");
    expect(past.status).toBe(400);
    expect(await past.json()).toMatchObject({ code: "ACCESS_UNTIL_INVALID" });
    const missing = await call(`/api/admin/invites/${id}/resend`, {
      cookie: adminCookie,
      body: {},
    });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ code: "BAD_REQUEST" });
    expect((await auditOf(id)).map((r) => r.action)).toEqual(["invite.created"]);
  });

  it("answers 404 for an unknown invite", async () => {
    const res = await resend(randomUUID());
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "INVITE_NOT_FOUND" });
  });

  it("refuses an invite whose address got an account another way, writing nothing", async () => {
    const email = newEmail();
    const { id } = await invite(email);
    await access.createAccount({ email: `x${email}`, password: PASSWORD, role: "admin" });
    await db.user.update({ where: { email: `x${email}` }, data: { email } });

    const res = await resend(id);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "ACCOUNT_EXISTS" });
    expect((await auditOf(id)).map((r) => r.action)).toEqual(["invite.created"]);
  });

  describe("when the audit record cannot be written", () => {
    beforeAll(async () => {
      await db.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION test_fail_resend_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.action = 'invite.resent' AND EXISTS (
            SELECT 1 FROM invite WHERE id::text = NEW.target_id AND email LIKE 'resend-rollback-%'
          ) THEN
            RAISE EXCEPTION 'forced failure';
          END IF;
          RETURN NEW;
        END $$`);
      await db.$executeRawUnsafe(`
        CREATE OR REPLACE TRIGGER test_fail_resend_audit BEFORE INSERT ON audit_record
        FOR EACH ROW EXECUTE FUNCTION test_fail_resend_audit()`);
    });
    afterAll(async () => {
      await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS test_fail_resend_audit ON audit_record");
      await db.$executeRawUnsafe("DROP FUNCTION IF EXISTS test_fail_resend_audit()");
    });

    it("keeps the old link and mails nothing", async () => {
      const email = newEmail("resend-rollback-");
      const { id, token } = await invite(email);
      const sent = mails.length;

      expect((await resend(id)).status).toBe(500);

      expect(mails.length).toBe(sent);
      expect((await signUp(email, token)).status).toBe(200);
    });
  });
});

describe("a new invite to an address", () => {
  const resend = (id: string) =>
    call(`/api/admin/invites/${id}/resend`, {
      cookie: adminCookie,
      body: { accessUntil: "2027-02-28" },
    });

  it("revokes its older unused invite, audited on both, and only the new link works", async () => {
    const email = newEmail();
    const first = await invite(email);
    const second = await invite(email);

    expect((await auditOf(second.id))[0]).toMatchObject({
      action: "invite.created",
      actorId: admin.id,
      after: { revokedInviteIds: first.id },
    });
    expect(await auditOf(first.id)).toEqual([
      expect.objectContaining({ action: "invite.created" }),
      {
        action: "invite.revoked",
        actorId: admin.id,
        before: { usedAt: null },
        after: { usedAt: NOW.toISOString(), replacedBy: second.id },
      },
    ]);
    const rows = await walk([second.id], 50);
    expect(rows.filter((r) => r.email === email).map((r) => r.id)).toEqual([second.id]);

    // A revoked invite is refused as used or replaced; nothing stored tells the two apart.
    const again = await resend(first.id);
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({
      code: "INVITE_USED",
      message: "This invite has been used or replaced by a newer one",
    });

    expect((await signUp(email, first.token)).status).not.toBe(200);
    expect((await signUp(email, second.token)).status).toBe(200);
  });

  it("leaves exactly one unused invite when several are sent at the same moment", async () => {
    const email = newEmail();
    // Several at once, so their transactions overlap: without the per-address lock each would
    // miss the others' new rows and several would stay usable.
    const sent = await Promise.all(Array.from({ length: 8 }, () => invite(email)));

    const unused = await db.invite.findMany({ where: { email, usedAt: null } });
    expect(unused).toHaveLength(1);
    for (const { id } of sent.filter(({ id }) => id !== unused[0]?.id))
      expect((await auditOf(id)).map((r) => r.action)).toEqual([
        "invite.created",
        "invite.revoked",
      ]);
  });

  it("is refused once the address has an account, and the account keeps its inviter", async () => {
    const email = newEmail();
    const { id, token } = await invite(email);
    expect((await signUp(email, token)).status).toBe(200);
    const user = await db.user.findUniqueOrThrow({ where: { email } });

    const res = await call("/api/admin/invites", {
      cookie: adminCookie,
      body: { email: email.toUpperCase(), accessUntil: "2026-12-31" },
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "ACCOUNT_EXISTS" });
    expect(await db.invite.findMany({ where: { email }, select: { id: true } })).toEqual([{ id }]);
    const rows = await walk([user.id], 50);
    expect(rows.find((r) => r.id === user.id)).toMatchObject({ invitedBy: adminEmail });
  });

  it("refuses to resend an invite left behind a newer unused one", async () => {
    const email = newEmail();
    const createdAt = new Date(Date.UTC(2003, 0, 1) + Math.floor(Math.random() * 1e10));
    // Two unused invites to one address, as left from before older ones were revoked.
    const [older, newer] = [randomUUID(), randomUUID()];
    await db.invite.createMany({
      data: [older, newer].map((id, i) => ({
        id,
        email,
        role: "user" as const,
        tokenHash: randomUUID(),
        expiresAt: NOW,
        createdAt: new Date(createdAt.getTime() + i),
      })),
    });

    const res = await resend(older);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      code: "INVITE_REPLACED",
      message: "This invite was replaced by a newer one",
    });
    expect((await resend(newer)).status).toBe(200);
  });
});

describe("POST /api/admin/users/{id}/access", () => {
  const change = (id: string, body: unknown) =>
    call(`/api/admin/users/${id}/access`, { cookie: adminCookie, body });

  async function newUser() {
    const email = newEmail();
    return access.createAccount({
      email,
      password: PASSWORD,
      role: "user",
      accessUntil: ACCESS_UNTIL,
    });
  }

  it("sets a new last day and ends access, each audited with the admin as actor", async () => {
    const { id } = await newUser();

    const extended = await change(id, { until: "2027-02-28" });
    expect(extended.status).toBe(200);
    expect(await extended.json()).toEqual({ id, accessUntil: "2027-03-01T00:00:00.000Z" });

    const ended = await change(id, { end: true });
    expect(ended.status).toBe(200);
    expect(await ended.json()).toEqual({ id, accessUntil: NOW.toISOString() });

    expect(await auditOf(id)).toEqual([
      {
        action: "access.changed",
        actorId: admin.id,
        before: { accessUntil: ACCESS_UNTIL.toISOString() },
        after: { accessUntil: "2027-03-01T00:00:00.000Z" },
      },
      {
        action: "access.ended",
        actorId: admin.id,
        before: { accessUntil: "2027-03-01T00:00:00.000Z" },
        after: { accessUntil: NOW.toISOString() },
      },
    ]);

    const again = await change(id, { end: true });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: "ACCESS_ALREADY_ENDED" });
  });

  it("refuses to change an admin's access, writing nothing", async () => {
    const res = await change(admin.id, { until: "2027-02-28" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "ACCESS_PERMANENT" });
    expect(await auditOf(admin.id)).toEqual([]);
    expect((await db.user.findUniqueOrThrow({ where: { id: admin.id } })).accessUntil).toBeNull();
  });

  it("accepts today as the last day and refuses a day that has passed", async () => {
    const { id } = await newUser();
    const past = await change(id, { until: "2026-12-06" });
    expect(past.status).toBe(400);
    expect(await past.json()).toMatchObject({ code: "ACCESS_UNTIL_INVALID" });
    expect((await change(id, { until: "2026-12-07" })).status).toBe(200);
  });

  it.each([
    ["both", { until: "2027-02-28", end: true }],
    ["end false", { end: false }],
    ["a timestamp", { until: "2027-02-28T00:00:00Z" }],
  ])("refuses a body with %s", async (_name, body) => {
    const { id } = await newUser();
    const res = await change(id, body);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "BAD_REQUEST" });
    expect(await auditOf(id)).toEqual([]);
  });

  it("answers 404 for an unknown user", async () => {
    const res = await change("nobody", { end: true });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "USER_NOT_FOUND" });
  });
});

describe("POST /api/admin/users/{id}/block and /unblock", () => {
  const block = (id: string, action: "block" | "unblock" = "block") =>
    call(`/api/admin/users/${id}/${action}`, { cookie: adminCookie, body: {} });

  async function newUser(prefix = "") {
    const email = newEmail(prefix);
    const { id } = await access.createAccount({
      email,
      password: PASSWORD,
      role: "user",
      accessUntil: ACCESS_UNTIL,
    });
    return { id, email };
  }

  const signInStatus = async (email: string) =>
    (await call("/api/auth/sign-in/email", { body: { email, password: PASSWORD } })).status;

  const sessionOf = async (cookie: string) =>
    (await call("/api/auth/get-session", { method: "GET", cookie })).json();

  it("ends the sessions and refuses sign-in; unblocking restores it with the same access", async () => {
    const { id, email } = await newUser();
    const cookie = await signedIn(email);
    expect(await sessionOf(cookie)).toMatchObject({ user: { email } });

    const blocked = await block(id);
    expect(blocked.status).toBe(200);
    expect(await blocked.json()).toEqual({ id, blockedAt: NOW.toISOString() });
    expect(await sessionOf(cookie)).toBeNull();
    expect(await db.session.count({ where: { userId: id } })).toBe(0);
    const refused = await call("/api/auth/sign-in/email", { body: { email, password: PASSWORD } });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: USER_BLOCKED.code });
    expect(await db.session.count({ where: { userId: id } })).toBe(0);
    expect((await walk([id], 50)).find((r) => r.id === id)).toMatchObject({
      status: "blocked",
      blockedAt: NOW.toISOString(),
      accessUntil: ACCESS_UNTIL.toISOString(),
    });

    const unblocked = await block(id, "unblock");
    expect(unblocked.status).toBe(200);
    expect(await unblocked.json()).toEqual({ id, blockedAt: null });
    expect(await signInStatus(email)).toBe(200);
    expect(await db.user.findUniqueOrThrow({ where: { id } })).toMatchObject({
      accessUntil: ACCESS_UNTIL,
      blockedAt: null,
    });
    expect((await walk([id], 50)).find((r) => r.id === id)).toMatchObject({
      status: "active",
      blockedAt: null,
    });

    expect(await auditOf(id)).toEqual([
      {
        action: "user.blocked",
        actorId: admin.id,
        before: { blockedAt: null },
        after: { blockedAt: NOW.toISOString() },
      },
      {
        action: "user.unblocked",
        actorId: admin.id,
        before: { blockedAt: NOW.toISOString() },
        after: { blockedAt: null },
      },
    ]);
  });

  it("refuses to block twice or unblock an account that is not blocked, writing nothing", async () => {
    const { id } = await newUser();
    const notBlocked = await block(id, "unblock");
    expect(notBlocked.status).toBe(409);
    expect(await notBlocked.json()).toMatchObject({ code: "USER_NOT_BLOCKED" });
    expect((await block(id)).status).toBe(200);
    const twice = await block(id);
    expect(twice.status).toBe(409);
    expect(await twice.json()).toMatchObject({ code: "USER_ALREADY_BLOCKED" });
    expect((await auditOf(id)).map((r) => r.action)).toEqual(["user.blocked"]);
  });

  it("unblocks once when two admins unblock at the same moment", async () => {
    const { id } = await newUser();
    expect((await block(id)).status).toBe(200);
    const statuses = await Promise.all([block(id, "unblock"), block(id, "unblock")]);
    expect(statuses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await auditOf(id)).map((r) => r.action)).toEqual(["user.blocked", "user.unblocked"]);
  });

  it("blocks once when two admins block at the same moment", async () => {
    const { id } = await newUser();
    const statuses = await Promise.all([block(id), block(id), block(id)]);
    expect(statuses.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect((await auditOf(id)).map((r) => r.action)).toEqual(["user.blocked"]);
  });

  it("refuses the admin's own account, writing nothing", async () => {
    const res = await block(admin.id);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "BLOCK_SELF" });
    expect(await auditOf(admin.id)).toEqual([]);
    expect(await sessionOf(adminCookie)).toMatchObject({ user: { email: adminEmail } });
  });

  it("refuses another admin, writing nothing", async () => {
    const other = await access.createAccount({
      email: newEmail(),
      password: PASSWORD,
      role: "admin",
    });
    const res = await block(other.id);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "BLOCK_ADMIN" });
    expect(await auditOf(other.id)).toEqual([]);
    expect((await db.user.findUniqueOrThrow({ where: { id: other.id } })).blockedAt).toBeNull();
  });

  it("refuses a sign-in whose session is stored just after a block deleted the others", async () => {
    const { id, email } = await newUser("race-block-");
    // Test-only: the block lands between the sign-in's check and its session insert, as a
    // concurrent block could. Without the check after the insert, the new session would live.
    await db.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION test_block_during_sign_in() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM "user" WHERE id = NEW.user_id AND email LIKE 'race-block-%'
        ) THEN
          UPDATE "user" SET blocked_at = now() WHERE id = NEW.user_id;
          DELETE FROM session WHERE user_id = NEW.user_id;
        END IF;
        RETURN NEW;
      END $$`);
    await db.$executeRawUnsafe(`
      CREATE OR REPLACE TRIGGER test_block_during_sign_in BEFORE INSERT ON session
      FOR EACH ROW EXECUTE FUNCTION test_block_during_sign_in()`);
    try {
      const res = await call("/api/auth/sign-in/email", { body: { email, password: PASSWORD } });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: USER_BLOCKED.code });
      expect(res.headers.getSetCookie().some((c) => /session_token=[^;]/.test(c))).toBe(false);
      expect(await db.session.count({ where: { userId: id } })).toBe(0);
    } finally {
      await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS test_block_during_sign_in ON session");
      await db.$executeRawUnsafe("DROP FUNCTION IF EXISTS test_block_during_sign_in()");
    }
  });

  it("makes a sign-in wait for a block in progress, then refuses it", async () => {
    const { id, email } = await newUser();
    let signIn: ReturnType<typeof call> | undefined;
    let waited = false;
    // The block is held open on its own connection while the sign-in runs: the sign-in's check
    // after storing its session must wait for the row lock, then see the committed block.
    await db.$transaction(
      async (tx) => {
        await tx.user.update({ where: { id }, data: { blockedAt: NOW } });
        signIn = call("/api/auth/sign-in/email", { body: { email, password: PASSWORD } });
        for (let tries = 0; tries < 200; tries++) {
          const rows = await db.$queryRaw<{ waiting: number }[]>`
            SELECT count(*)::int AS waiting FROM pg_stat_activity
            WHERE wait_event_type = 'Lock' AND query LIKE '%FOR SHARE%'`;
          waited = (rows[0]?.waiting ?? 0) > 0;
          if (waited) break;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        await tx.session.deleteMany({ where: { userId: id } });
      },
      { timeout: 10_000 },
    );
    const res = await signIn;
    expect(waited).toBe(true);
    expect(res?.status).toBe(403);
    expect(await res?.json()).toMatchObject({ code: USER_BLOCKED.code });
    expect(await db.session.count({ where: { userId: id } })).toBe(0);
  });

  it("answers 404 for an unknown account and for an invite", async () => {
    const { id: inviteId } = await invite(newEmail());
    for (const id of ["nobody", inviteId]) {
      const res = await block(id);
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ code: "USER_NOT_FOUND" });
    }
  });

  describe("when the audit record cannot be written", () => {
    beforeAll(async () => {
      await db.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION test_fail_block_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.action = 'user.blocked' AND EXISTS (
            SELECT 1 FROM "user" WHERE id = NEW.target_id AND email LIKE 'block-rollback-%'
          ) THEN
            RAISE EXCEPTION 'forced failure';
          END IF;
          RETURN NEW;
        END $$`);
      await db.$executeRawUnsafe(`
        CREATE OR REPLACE TRIGGER test_fail_block_audit BEFORE INSERT ON audit_record
        FOR EACH ROW EXECUTE FUNCTION test_fail_block_audit()`);
    });
    afterAll(async () => {
      await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS test_fail_block_audit ON audit_record");
      await db.$executeRawUnsafe("DROP FUNCTION IF EXISTS test_fail_block_audit()");
    });

    it("leaves the account unblocked and its sessions open", async () => {
      const email = newEmail("block-rollback-");
      const { id } = await access.createAccount({
        email,
        password: PASSWORD,
        role: "user",
        accessUntil: ACCESS_UNTIL,
      });
      const cookie = await signedIn(email);

      expect((await block(id)).status).toBe(500);

      expect((await db.user.findUniqueOrThrow({ where: { id } })).blockedAt).toBeNull();
      expect(await sessionOf(cookie)).toMatchObject({ user: { email } });
    });
  });
});

describe("the last sign-in", () => {
  it("is empty before the first sign-in, set by each one, and listed", async () => {
    const email = newEmail();
    const { id } = await access.createAccount({
      email,
      password: PASSWORD,
      role: "user",
      accessUntil: ACCESS_UNTIL,
    });
    // Creating the account opens a session too, which is not a sign-in.
    expect((await walk([id], 50)).find((r) => r.id === id)).toMatchObject({ lastSignInAt: null });

    await signedIn(email);
    expect((await db.user.findUniqueOrThrow({ where: { id } })).lastSignInAt).toEqual(NOW);
    // An earlier sign-in is replaced by the next one.
    await db.user.update({
      where: { id },
      data: { lastSignInAt: new Date("2026-11-01T00:00:00Z") },
    });
    await signedIn(email);
    expect((await db.user.findUniqueOrThrow({ where: { id } })).lastSignInAt).toEqual(NOW);
    expect((await walk([id], 50)).find((r) => r.id === id)).toMatchObject({
      lastSignInAt: NOW.toISOString(),
    });
  });

  it("is not changed by a refused sign-in", async () => {
    const email = newEmail();
    const { id } = await access.createAccount({
      email,
      password: PASSWORD,
      role: "user",
      accessUntil: ACCESS_UNTIL,
    });
    const res = await call("/api/auth/sign-in/email", { body: { email, password: "wrong one!" } });
    expect(res.status).toBe(401);
    expect((await db.user.findUniqueOrThrow({ where: { id } })).lastSignInAt).toBeNull();
  });

  it("is not audited", async () => {
    const email = newEmail();
    const { id } = await access.createAccount({
      email,
      password: PASSWORD,
      role: "user",
      accessUntil: ACCESS_UNTIL,
    });
    await signedIn(email);
    expect(await auditOf(id)).toEqual([]);
  });
});

describe("while the accounts flag is off", () => {
  const off = createTestApp({ databaseUrl, accounts: false });
  afterAll(() => off.db.$disconnect());

  it.each([
    ["GET", "/api/admin/users"],
    ["GET", "/api/admin/audit"],
    ["POST", `/api/admin/invites/${randomUUID()}/resend`],
    ["POST", "/api/admin/users/x/access"],
    ["POST", "/api/admin/users/x/block"],
    ["POST", "/api/admin/users/x/unblock"],
  ])("%s %s answers 404", async (method, path) => {
    const res = await off.app.request(path, { method });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: "NOT_FOUND", message: "Not found" });
  });
});
