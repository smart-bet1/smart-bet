import { randomUUID } from "node:crypto";
import {
  type AuditAction,
  type AuditRecord,
  auditActions,
  auditPageSchema,
  FORWARDED_CLIENT_IP_HEADER,
} from "@smart-bet/contracts";
import type { AccessAuditEntry, AuditEntry, FeedbackAuditEntry } from "@smart-bet/core";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { afterAll, describe, expect, it } from "vitest";
import { ACCESS_UNTIL, ADMIN_ORIGIN, createTestApp, WEB_ORIGIN } from "./test-access.ts";

// The admin audit log: every action written today is readable with its before and after values,
// filtered and paged, by admins only, and nothing can change or delete a record.

const databaseUrl = loadConfigOrExit().databaseUrl;
const { app, db, access, entitlements, mails } = createTestApp({ databaseUrl });
afterAll(() => db.$disconnect());

const PASSWORD = "correct horse battery";
const newEmail = (prefix = "") => `${prefix}${randomUUID()}@example.com`;
// Sign-in is rate-limited per client address, so every request speaks from its own.
const newIp = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join(".")}`;

type Call = { method?: string; cookie?: string; body?: unknown; origin?: string };

const call = (path: string, { method = "POST", cookie, body, origin = ADMIN_ORIGIN }: Call = {}) =>
  app.request(path, {
    method,
    headers: {
      "content-type": "application/json",
      [FORWARDED_CLIENT_IP_HEADER]: newIp(),
      origin,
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

const adminEmail = newEmail("audit-admin-");
const admin = await access.createAccount({ email: adminEmail, password: PASSWORD, role: "admin" });
const adminCookie = await signedIn(adminEmail);

const userEmail = newEmail("audit-user-");
await access.createAccount({
  email: userEmail,
  password: PASSWORD,
  role: "user",
  accessUntil: ACCESS_UNTIL,
});
const userCookie = await signedIn(userEmail);

const tokenMailedTo = (email: string) => {
  const mail = mails.findLast((m) => m.to === email);
  return new URL(mail?.text.match(/https?:\/\/\S+/)?.[0] ?? "").searchParams.get("token") ?? "";
};

async function ok(res: Response | Promise<Response>, status = 200) {
  const answer = await res;
  expect(answer.status).toBe(status);
  return (await answer.json()) as { id: string };
}

// Seeds one record of every action through the real flows, all about one address: two invites
// (the first revoked by the second), a resend, the sign-up, access changes by an admin and by
// the operator command, then a block and an unblock.
const seededEmail = newEmail("audit-seed-");
const first = await ok(
  call("/api/admin/invites", {
    cookie: adminCookie,
    body: { email: seededEmail, accessUntil: "2026-12-31" },
  }),
  201,
);
const second = await ok(
  call("/api/admin/invites", {
    cookie: adminCookie,
    body: { email: seededEmail, accessUntil: "2026-12-31" },
  }),
  201,
);
await ok(
  call(`/api/admin/invites/${second.id}/resend`, {
    cookie: adminCookie,
    body: { accessUntil: "2027-01-15" },
  }),
);
await ok(
  call("/api/auth/sign-up/email", {
    body: {
      email: seededEmail,
      password: PASSWORD,
      name: "",
      inviteToken: tokenMailedTo(seededEmail),
    },
  }),
);
const seeded = await db.user.findUniqueOrThrow({ where: { email: seededEmail } });
await ok(
  call(`/api/admin/users/${seeded.id}/access`, {
    cookie: adminCookie,
    body: { until: "2027-01-31" },
  }),
);
await entitlements.changeAccess({ email: seededEmail, change: { kind: "end" } });
await ok(call(`/api/admin/users/${seeded.id}/block`, { cookie: adminCookie, body: {} }));
await ok(call(`/api/admin/users/${seeded.id}/unblock`, { cookie: adminCookie, body: {} }));
// The seeded user reports something from the web app, and an admin works on it.
const report = await ok(
  call("/api/feedback", {
    origin: WEB_ORIGIN,
    cookie: await signedIn(seededEmail),
    body: {
      text: "Не грузится",
      category: null,
      context: {
        url: "/",
        filters: {},
        theme: "light",
        appVersion: "0.0.0",
        clientTime: "2026-12-07T12:00:00.000Z",
      },
    },
  }),
  201,
);
await ok(
  call(`/api/admin/feedback/${report.id}/status`, {
    cookie: adminCookie,
    body: { from: "new", status: "done" },
  }),
);

const get = (query: string, cookie = adminCookie) =>
  call(`/api/admin/audit${query}`, { method: "GET", cookie });

async function page(query: string) {
  const res = await get(query);
  expect(res.status).toBe(200);
  return auditPageSchema.parse(await res.json());
}

/** Every record the query finds, page by page. */
async function all(query: string, limit = 50) {
  const records: AuditRecord[] = [];
  let cursor: string | null = null;
  for (let pages = 0; pages < 100; pages++) {
    const result = await page(`${query}&limit=${limit}${cursor ? `&cursor=${cursor}` : ""}`);
    expect(result.records.length).toBeLessThanOrEqual(limit);
    records.push(...result.records);
    cursor = result.nextCursor;
    if (!cursor) break;
  }
  return records;
}

const bySeeded = `?target=${encodeURIComponent(seededEmail)}`;
const byReport = `?target=${report.id}`;

// The actions the modules may write are exactly the contract's list, which the admin area names
// and filters by: a mismatch either way fails type checking here.
type Written = AuditEntry["action"] | AccessAuditEntry["action"] | FeedbackAuditEntry["action"];
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const writtenIsTheContractList: Same<Written, AuditAction> = true;

describe("GET /api/admin/audit", () => {
  it("writes exactly the contract's actions, as the compiler checks", () => {
    expect(writtenIsTheContractList).toBe(true);
  });

  it("shows a seeded record of every action, with its before and after values", async () => {
    const records = [...(await all(bySeeded)), ...(await all(byReport))];
    expect([...new Set(records.map((r) => r.action))].sort()).toEqual([...auditActions].sort());

    const stored = await db.auditRecord.findMany({
      where: { targetId: { in: [first.id, second.id, seeded.id, report.id] } },
    });
    expect(records).toHaveLength(stored.length);
    for (const row of stored)
      expect(records.find((r) => r.id === row.id)).toMatchObject({
        at: row.at.toISOString(),
        action: row.action,
        before: row.before,
        after: row.after,
      });
  });

  it("names the actor by email, and has no actor for the operator or a registering invitee", async () => {
    const records = await all(bySeeded);
    const actorOf = (action: string) => records.find((r) => r.action === action)?.actor;
    for (const action of ["invite.created", "invite.revoked", "invite.resent", "user.blocked"])
      expect(actorOf(action)).toEqual({ id: admin.id, email: adminEmail });
    expect(actorOf("invite.used")).toBeNull();
    expect(actorOf("access.ended")).toBeNull();
    expect((await all(byReport))[0]).toMatchObject({
      action: "feedback.status_changed",
      actor: { id: admin.id, email: adminEmail },
      target: { type: "feedback", id: report.id, email: null },
      before: { status: "new" },
      after: { status: "done" },
    });
  });

  it("names each target by its account's or invite's email", async () => {
    const records = await all(bySeeded);
    expect(records.find((r) => r.action === "invite.revoked")?.target).toEqual({
      type: "invite",
      id: first.id,
      email: seededEmail,
    });
    expect(records.find((r) => r.action === "user.blocked")?.target).toEqual({
      type: "user",
      id: seeded.id,
      email: seededEmail,
    });
  });

  it("falls back to the raw IDs when no row has them any more", async () => {
    const [actorId, targetId] = [randomUUID(), randomUUID()];
    await db.auditRecord.create({
      data: { actorId, action: "user.blocked", targetType: "user", targetId },
    });
    const { records } = await page(`?target=${targetId}`);
    expect(records).toEqual([
      expect.objectContaining({
        actor: { id: actorId, email: null },
        target: { type: "user", id: targetId, email: null },
        before: null,
        after: null,
      }),
    ]);
  });

  it("lists newest first, every record once, across pages", async () => {
    const paged = await all(bySeeded, 2);
    const whole = await all(bySeeded);
    expect(paged.map((r) => r.id)).toEqual(whole.map((r) => r.id));
    expect(new Set(paged.map((r) => r.id)).size).toBe(paged.length);
    const times = paged.map((r) => r.at);
    expect(times).toEqual([...times].sort().reverse());
  });

  it("filters by action", async () => {
    const records = await all(`${bySeeded}&action=access.changed`);
    expect(records.map((r) => r.action)).toEqual(["access.changed"]);
    expect(records[0]?.after).toEqual({ accessUntil: "2027-02-01T00:00:00.000Z" });
  });

  it("filters by actor, by email in any case or by ID", async () => {
    const byEmail = await all(`${bySeeded}&actor=${encodeURIComponent(adminEmail.toUpperCase())}`);
    const byId = await all(`${bySeeded}&actor=${admin.id}`);
    expect(byEmail.length).toBeGreaterThan(0);
    expect(byEmail.every((r) => r.actor?.id === admin.id)).toBe(true);
    expect(byId.map((r) => r.id)).toEqual(byEmail.map((r) => r.id));
  });

  it("finds nothing for an actor email no user has", async () => {
    expect(await all(`?actor=${encodeURIComponent(newEmail("audit-nobody-"))}`)).toEqual([]);
  });

  it("finds an actor by ID after its user is gone", async () => {
    const actorId = randomUUID();
    const record = await db.auditRecord.create({
      data: { actorId, action: "user.blocked", targetType: "user", targetId: randomUUID() },
    });
    expect((await all(`?actor=${actorId}`)).map((r) => r.id)).toEqual([record.id]);
  });

  it("filters by target: an ID finds only that target, an email its account and invites", async () => {
    const byUserId = await all(`?target=${seeded.id}`);
    expect(new Set(byUserId.map((r) => r.action))).toEqual(
      new Set(["access.changed", "access.ended", "user.blocked", "user.unblocked"]),
    );
    const byInviteId = await all(`?target=${first.id}`);
    expect(byInviteId.map((r) => r.action).sort()).toEqual(["invite.created", "invite.revoked"]);
  });

  it("filters by UTC days, both ends inclusive", async () => {
    const [newest] = await all(bySeeded);
    const day = newest?.at.slice(0, 10) ?? "";
    const dayBefore = new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
    const dayAfter = new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
    expect((await all(`${bySeeded}&from=${day}&to=${day}`)).map((r) => r.id)).toContain(newest?.id);
    expect(await all(`${bySeeded}&to=${dayBefore}`)).not.toContainEqual(newest);
    expect(await all(`${bySeeded}&from=${dayAfter}`)).toEqual([]);
  });

  it.each([
    "?action=user.deleted",
    "?from=2026-12-02&to=2026-12-01",
    "?cursor=nonsense",
    "?limit=101",
  ])("answers 400 to %s", async (query) => {
    const res = await get(query);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "BAD_REQUEST" });
  });

  it("answers 403 to a user and 401 without a session", async () => {
    const res = await get("", userCookie);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: "FORBIDDEN", message: "Not allowed" });
    expect((await call("/api/admin/audit", { method: "GET" })).status).toBe(401);
  });
});

describe("the audit log stays append-only", () => {
  it("has no route that writes to it", () => {
    const routes = app.routes.filter((route) => route.path.includes("audit"));
    expect(routes.length).toBeGreaterThan(0);
    expect(routes.every((route) => route.method === "GET")).toBe(true);
  });

  it.each(["PUT", "PATCH", "DELETE", "POST"])("answers %s on a record with 404", async (method) => {
    const [record] = await all(bySeeded);
    const res = await call(`/api/admin/audit/${record?.id}`, {
      method,
      cookie: adminCookie,
      body: {},
    });
    expect(res.status).toBe(404);
    expect(await db.auditRecord.findUnique({ where: { id: record?.id ?? "" } })).toMatchObject({
      action: record?.action,
    });
  });

  it("is refused updates, deletes and truncation by the database", async () => {
    const [record] = await all(bySeeded);
    const id = record?.id ?? "";
    await expect(
      db.auditRecord.update({ where: { id }, data: { action: "edited" } }),
    ).rejects.toThrow(/append-only/);
    await expect(db.auditRecord.delete({ where: { id } })).rejects.toThrow(/append-only/);
    await expect(db.$executeRawUnsafe("TRUNCATE audit_record")).rejects.toThrow(/append-only/);
    expect(await db.auditRecord.findUnique({ where: { id } })).toMatchObject({
      action: record?.action,
    });
  });
});

describe("the audit log is indexed for its paging and actor filter", () => {
  it("has an (at DESC, id DESC) index and an actor_id index", async () => {
    const rows = await db.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'audit_record'`;
    const definitions = rows.map((row) => row.indexdef);
    expect(definitions).toContainEqual(expect.stringContaining("(at DESC, id DESC)"));
    expect(definitions).toContainEqual(expect.stringContaining("(actor_id)"));
  });
});
