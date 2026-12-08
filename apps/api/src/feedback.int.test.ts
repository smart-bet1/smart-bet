import { randomUUID } from "node:crypto";
import {
  FEEDBACK_TEXT_MAX_LENGTH,
  FEEDBACK_URL_MAX_LENGTH,
  type FeedbackReport,
  FORWARDED_CLIENT_IP_HEADER,
  feedbackPageSchema,
  feedbackReportSchema,
} from "@smart-bet/contracts";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACCESS_UNTIL, ADMIN_ORIGIN, createTestApp, NOW, WEB_ORIGIN } from "./test-access.ts";

const databaseUrl = loadConfigOrExit().databaseUrl;
const { app, db, access } = createTestApp({ databaseUrl });
afterAll(() => db.$disconnect());

const PASSWORD = "correct horse battery";

// Sign-in is rate-limited per client IP, so each sign-in speaks from its own address.
const newIp = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join(".")}`;

type Call = { cookie?: string; body?: unknown; method?: string; origin?: string; type?: string };

const call = (
  path: string,
  { cookie, body, method = "POST", origin = WEB_ORIGIN, type = "application/json" }: Call = {},
) =>
  app.request(path, {
    method,
    headers: {
      "content-type": type,
      origin,
      [FORWARDED_CLIENT_IP_HEADER]: newIp(),
      ...(cookie ? { cookie } : {}),
    },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });

const signedIn = async (role: "user" | "admin") => {
  const email = `${randomUUID()}@example.com`;
  const { id } = await access.createAccount({
    email,
    password: PASSWORD,
    role,
    ...(role === "user" ? { accessUntil: ACCESS_UNTIL } : {}),
  });
  const res = await call("/api/auth/sign-in/email", { body: { email, password: PASSWORD } });
  expect(res.status).toBe(200);
  const cookie = res.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  return { id, email, cookie };
};

const user = await signedIn("user");
const admin = await signedIn("admin");

const feedback = (overrides: Record<string, unknown> = {}) => ({
  text: "Фильтр по лиге сбрасывается после обновления страницы",
  category: "bug",
  context: {
    url: "/matches?sport=football&league=epl",
    filters: { sport: "football", league: ["epl", "laliga"], odds: { min: "1.50" } },
    theme: "dark",
    appVersion: "0.0.0+abc1234",
    clientTime: "2026-12-07T15:04:05.678+03:00",
  },
  ...overrides,
});

/** A row as the API stores it, for writing past the API's checks. */
const storedRow = () => ({
  authorId: user.id,
  text: "Written directly",
  url: "/matches",
  filters: {},
  theme: "light",
  appVersion: "0.0.0",
  clientTime: NOW,
});

const stored = (id: string) => db.feedback.findUniqueOrThrow({ where: { id } });

describe("POST /api/feedback", () => {
  it("stores the text and every context field, as new, by the signed-in user", async () => {
    const res = await call("/api/feedback", { cookie: user.cookie, body: feedback() });

    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const row = await stored(id);
    expect(row).toMatchObject({
      authorId: user.id,
      text: "Фильтр по лиге сбрасывается после обновления страницы",
      category: "bug",
      status: "new",
      url: "/matches?sport=football&league=epl",
      filters: { sport: "football", league: ["epl", "laliga"], odds: { min: "1.50" } },
      theme: "dark",
      appVersion: "0.0.0+abc1234",
      clientTime: new Date("2026-12-07T12:04:05.678Z"),
      truncated: false,
    });
    expect(row.createdAt).toBeInstanceOf(Date);
  });

  it("stores feedback without a category", async () => {
    const res = await call("/api/feedback", {
      cookie: admin.cookie,
      body: feedback({ category: null }),
    });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    expect(await stored(id)).toMatchObject({ authorId: admin.id, category: null });
  });

  it("never stores a token from the URL or the filter state", async () => {
    const body = feedback({
      context: {
        ...feedback().context,
        url: "/reset-password?token=secret-reset&lang=ru#access_token=x",
        filters: { token: "secret-invite", lang: "ru" },
      },
    });
    const res = await call("/api/feedback", { cookie: user.cookie, body });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const row = await stored(id);
    expect(row.url).toBe("/reset-password?lang=ru");
    expect(row.filters).toEqual({ lang: "ru" });
    expect(JSON.stringify(row)).not.toContain("secret-");
  });

  it("stores a report whose URL and filters are too long, cut and marked as such", async () => {
    const body = feedback({
      context: {
        ...feedback().context,
        url: `/matches?q=${"a".repeat(3000)}`,
        filters: { sport: "football", big: "b".repeat(9000) },
      },
    });
    const res = await call("/api/feedback", { cookie: user.cookie, body });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const row = await stored(id);
    expect(row.url).toHaveLength(FEEDBACK_URL_MAX_LENGTH);
    expect(row.filters).toEqual({ sport: "football" });
    expect(row.truncated).toBe(true);
  });

  it("accepts feedback from a user whose access has ended", async () => {
    const expired = await signedIn("user");
    // The test app's clock is fixed at NOW: access ending then has ended.
    await db.user.update({ where: { id: expired.id }, data: { accessUntil: NOW } });
    const me = await call("/api/me/entitlements", { method: "GET", cookie: expired.cookie });
    expect(await me.json()).toEqual({ features: { data: false } });

    const res = await call("/api/feedback", { cookie: expired.cookie, body: feedback() });
    expect(res.status).toBe(201);
  });

  it("answers 401 without a session", async () => {
    expect((await call("/api/feedback", { body: feedback() })).status).toBe(401);
  });

  it("refuses a write from another origin", async () => {
    const res = await call("/api/feedback", {
      cookie: user.cookie,
      origin: "https://evil.example",
      body: feedback(),
    });
    expect(res.status).toBe(403);
  });

  it("refuses a body that is not JSON", async () => {
    const res = await call("/api/feedback", {
      cookie: user.cookie,
      type: "text/plain",
      body: feedback(),
    });
    expect(res.status).toBe(415);
  });

  it("rejects text over the limit in the standard error shape", async () => {
    const res = await call("/api/feedback", {
      cookie: user.cookie,
      body: feedback({ text: "a".repeat(FEEDBACK_TEXT_MAX_LENGTH + 1) }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "BAD_REQUEST",
      details: { text: [expect.any(String)] },
    });
  });

  it("rejects malformed JSON in the standard error shape", async () => {
    const res = await call("/api/feedback", { cookie: user.cookie, body: "{" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "BAD_REQUEST", message: expect.any(String) });
  });

  it("refuses a body over the size cap before parsing it", async () => {
    const res = await call("/api/feedback", {
      cookie: user.cookie,
      body: JSON.stringify(feedback({ padding: "a".repeat(70 * 1024) })),
    });
    expect(res.status).toBe(413);
  });
});

describe("the user-facing route", () => {
  // Users only send feedback; reading it is the admin inbox's, under /api/admin/feedback.
  it("has no route other than POST /api/feedback", () => {
    const routes = app.routes
      .filter((route) => route.path.startsWith("/api/feedback"))
      .map((route) => `${route.method} ${route.path}`);
    expect([...new Set(routes)].filter((route) => !route.startsWith("ALL "))).toEqual([
      "POST /api/feedback",
    ]);
  });

  it("answers POST with the new ID only, not the stored feedback", async () => {
    const res = await call("/api/feedback", { cookie: user.cookie, body: feedback() });
    expect(Object.keys((await res.json()) as object)).toEqual(["id"]);
  });

  it.each([
    ["user", () => user.cookie],
    ["admin", () => admin.cookie],
  ])("answers 404 to a %s asking for the list or one item", async (_role, cookie) => {
    const res = await call("/api/feedback", { cookie: user.cookie, body: feedback() });
    const { id } = (await res.json()) as { id: string };
    for (const path of ["/api/feedback", `/api/feedback/${id}`]) {
      const read = await call(path, { method: "GET", cookie: cookie() });
      expect(read.status).toBe(404);
      expect(await read.text()).not.toContain("Фильтр");
    }
  });
});

const sent = async (cookie: string, overrides: Record<string, unknown> = {}) => {
  const res = await call("/api/feedback", { cookie, body: feedback(overrides) });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
};

const read = (path: string, cookie = admin.cookie) =>
  call(`/api/admin/feedback${path}`, { method: "GET", cookie });

/** Walks pages of the query from the start until every one of `ids` was seen. */
async function walk(query: string, ids: string[], limit = 50) {
  const seen: FeedbackReport[] = [];
  let cursor: string | null = null;
  for (let pages = 0; pages < 200; pages++) {
    const res = await read(`?limit=${limit}${query}${cursor ? `&cursor=${cursor}` : ""}`);
    expect(res.status).toBe(200);
    const page = feedbackPageSchema.parse(await res.json());
    expect(page.reports.length).toBeLessThanOrEqual(limit);
    seen.push(...page.reports);
    cursor = page.nextCursor;
    if (!cursor || ids.every((id) => seen.some((report) => report.id === id))) break;
  }
  return seen;
}

const setStatus = (
  id: string,
  from: unknown,
  status: unknown,
  cookie = admin.cookie,
  origin = ADMIN_ORIGIN,
) => call(`/api/admin/feedback/${id}/status`, { cookie, origin, body: { from, status } });

const auditOf = (id: string) =>
  db.auditRecord.findMany({
    where: { targetType: "feedback", targetId: id },
    orderBy: { at: "asc" },
  });

describe("the admin feedback inbox", () => {
  it("lists reports newest first, every one once, across pages", async () => {
    const ids = [await sent(user.cookie), await sent(user.cookie), await sent(user.cookie)];
    const paged = await walk("", ids, 2);
    const mine = paged.filter((report) => ids.includes(report.id)).map((report) => report.id);
    expect(mine).toEqual([...ids].reverse());
    expect(new Set(paged.map((report) => report.id)).size).toBe(paged.length);
    const times = paged.map((report) => report.createdAt);
    expect(times).toEqual([...times].sort().reverse());
  });

  it("filters by status and by category, a report without one included", async () => {
    const idea = await sent(user.cookie, { category: "idea" });
    const none = await sent(user.cookie, { category: null });
    expect((await setStatus(idea, "new", "in_progress")).status).toBe(200);

    const inProgress = await walk("&status=in_progress", [idea]);
    expect(inProgress.map((report) => report.id)).toContain(idea);
    expect(inProgress.every((report) => report.status === "in_progress")).toBe(true);

    const ideas = await walk("&category=idea&status=in_progress", [idea]);
    expect(ideas.map((report) => report.id)).toContain(idea);
    expect(ideas.every((r) => r.category === "idea" && r.status === "in_progress")).toBe(true);

    const uncategorized = await walk("&category=none", [none]);
    expect(uncategorized.map((report) => report.id)).toContain(none);
    expect(uncategorized.every((report) => report.category === null)).toBe(true);
  });

  it("shows one report with its context, its author and a link on the web origin", async () => {
    const id = await sent(user.cookie);
    const res = await read(`/${id}`);
    expect(res.status).toBe(200);
    const report = feedbackReportSchema.parse(await res.json());
    expect(report).toEqual({
      id,
      createdAt: expect.any(String),
      status: "new",
      category: "bug",
      text: "Фильтр по лиге сбрасывается после обновления страницы",
      author: { id: user.id, email: user.email },
      context: {
        url: "/matches?sport=football&league=epl",
        webUrl: `${WEB_ORIGIN}/matches?sport=football&league=epl`,
        filters: { sport: "football", league: ["epl", "laliga"], odds: { min: "1.50" } },
        theme: "dark",
        appVersion: "0.0.0+abc1234",
        clientTime: "2026-12-07T12:04:05.678Z",
        truncated: false,
      },
    });
  });

  it("marks a report whose context was cut", async () => {
    const id = await sent(user.cookie, {
      context: { ...feedback().context, url: `/matches?q=${"a".repeat(3000)}` },
    });
    const report = feedbackReportSchema.parse(await (await read(`/${id}`)).json());
    expect(report.context.truncated).toBe(true);
    expect(report.context.webUrl?.startsWith(`${WEB_ORIGIN}/matches?q=aaa`)).toBe(true);
  });

  it.each([
    "//evil.example/matches",
    "https://evil.example/matches",
    "/\\evil.example/matches",
    "javascript:alert(1)",
  ])("never links a stored %s off the web origin", async (url) => {
    // Written past the API's checks, as a bad row or an older writer could have left it.
    const { id } = await db.feedback.create({
      data: { ...storedRow(), url },
      select: { id: true },
    });
    const report = feedbackReportSchema.parse(await (await read(`/${id}`)).json());
    expect(report.context).toMatchObject({ url, webUrl: null });
  });

  it("returns a stored theme it does not know as it is, in the list and the report", async () => {
    const { id } = await db.feedback.create({
      data: { ...storedRow(), theme: "sepia" },
      select: { id: true },
    });
    const listed = await walk("", [id]);
    expect(listed.find((report) => report.id === id)?.context.theme).toBe("sepia");
    const report = feedbackReportSchema.parse(await (await read(`/${id}`)).json());
    expect(report.context.theme).toBe("sepia");
  });

  it("shows the raw author ID once the account is gone", async () => {
    const authorId = randomUUID();
    const { id } = await db.feedback.create({
      data: { ...storedRow(), authorId },
      select: { id: true },
    });
    const report = feedbackReportSchema.parse(await (await read(`/${id}`)).json());
    expect(report.author).toEqual({ id: authorId, email: null });
  });

  it("answers 404 FEEDBACK_NOT_FOUND for an unknown report and 400 for a bad ID", async () => {
    const missing = await read(`/${randomUUID()}`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ code: "FEEDBACK_NOT_FOUND" });
    expect((await read("/not-a-uuid")).status).toBe(400);
  });

  it.each(["?status=closed", "?category=other", "?cursor=nonsense", "?limit=101"])(
    "answers 400 to %s",
    async (query) => {
      const res = await read(query);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "BAD_REQUEST" });
    },
  );
});

describe("changing a report's status", () => {
  it("stores the change and audits it with the actor, before and after", async () => {
    const id = await sent(user.cookie);
    const res = await setStatus(id, "new", "in_progress");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id, status: "in_progress" });
    expect((await stored(id)).status).toBe("in_progress");
    expect(await auditOf(id)).toEqual([
      expect.objectContaining({
        actorId: admin.id,
        action: "feedback.status_changed",
        targetType: "feedback",
        targetId: id,
        before: { status: "new" },
        after: { status: "in_progress" },
      }),
    ]);
  });

  it("moves in any direction, reopening a done report included", async () => {
    const id = await sent(user.cookie);
    let from = "new";
    for (const status of ["done", "new", "in_progress", "new"]) {
      expect((await setStatus(id, from, status)).status).toBe(200);
      from = status;
    }
    expect((await auditOf(id)).map((record) => record.after)).toEqual([
      { status: "done" },
      { status: "new" },
      { status: "in_progress" },
      { status: "new" },
    ]);
  });

  it("refuses a change made from a stale page with 409, writing nothing", async () => {
    const id = await sent(user.cookie);
    const other = await signedIn("admin");
    // Another admin moves the report while the first still sees it as new.
    expect((await setStatus(id, "new", "in_progress", other.cookie)).status).toBe(200);
    const res = await setStatus(id, "new", "done");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "FEEDBACK_STATUS_CONFLICT" });
    // Asking for the status it now has is stale too: someone else changed it.
    const same = await setStatus(id, "new", "in_progress");
    expect(same.status).toBe(409);
    expect(await same.json()).toMatchObject({ code: "FEEDBACK_STATUS_CONFLICT" });
    expect((await stored(id)).status).toBe("in_progress");
    expect((await auditOf(id)).map((record) => record.actorId)).toEqual([other.id]);
  });

  it("refuses the status the report already has with 409, writing nothing", async () => {
    const id = await sent(user.cookie);
    const res = await setStatus(id, "new", "new");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "FEEDBACK_STATUS_UNCHANGED" });
    expect(await auditOf(id)).toEqual([]);
  });

  it("answers 404 for an unknown report and 400 for an unknown status", async () => {
    const missing = await setStatus(randomUUID(), "new", "done");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ code: "FEEDBACK_NOT_FOUND" });
    const id = await sent(user.cookie);
    expect((await setStatus(id, "new", "closed")).status).toBe(400);
    expect((await stored(id)).status).toBe("new");
  });

  it("is refused from the web origin", async () => {
    const id = await sent(user.cookie);
    expect((await setStatus(id, "new", "done", admin.cookie, WEB_ORIGIN)).status).toBe(403);
    expect((await stored(id)).status).toBe("new");
  });

  describe("when the audit record cannot be written", () => {
    beforeAll(async () => {
      // Test-only: fails the audit insert of reports whose text marks them, so the rollback of
      // the status change shows.
      await db.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION test_fail_feedback_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.target_type = 'feedback' AND EXISTS (
            SELECT 1 FROM feedback WHERE id::text = NEW.target_id AND text LIKE 'rollback-%'
          ) THEN
            RAISE EXCEPTION 'forced failure';
          END IF;
          RETURN NEW;
        END $$`);
      await db.$executeRawUnsafe(`
        CREATE OR REPLACE TRIGGER test_fail_feedback_audit BEFORE INSERT ON audit_record
        FOR EACH ROW EXECUTE FUNCTION test_fail_feedback_audit()`);
    });
    afterAll(async () => {
      await db.$executeRawUnsafe("DROP TRIGGER IF EXISTS test_fail_feedback_audit ON audit_record");
      await db.$executeRawUnsafe("DROP FUNCTION IF EXISTS test_fail_feedback_audit()");
    });

    it("keeps the old status", async () => {
      const id = await sent(user.cookie, { text: `rollback-${randomUUID()}` });
      expect((await setStatus(id, "new", "done")).status).toBe(500);
      expect((await stored(id)).status).toBe("new");
    });
  });
});

describe("only admins reach the inbox", () => {
  it.each([
    ["GET", ""],
    ["GET", `/${randomUUID()}`],
    ["POST", `/${randomUUID()}/status`],
  ])(
    "%s /api/admin/feedback%s answers 403 to a user and 401 without a session",
    async (method, path) => {
      const body = method === "POST" ? { from: "new", status: "done" } : undefined;
      const asUser = await call(`/api/admin/feedback${path}`, {
        method,
        cookie: user.cookie,
        origin: ADMIN_ORIGIN,
        body,
      });
      expect(asUser.status).toBe(403);
      expect(await asUser.json()).toEqual({ code: "FORBIDDEN", message: "Not allowed" });
      const anonymous = await call(`/api/admin/feedback${path}`, {
        method,
        origin: ADMIN_ORIGIN,
        body,
      });
      expect(anonymous.status).toBe(401);
    },
  );
});

describe("while the accounts flag is off", () => {
  const off = createTestApp({ databaseUrl, accounts: false });
  afterAll(() => off.db.$disconnect());

  it.each([
    ["POST", "/api/feedback"],
    ["GET", "/api/admin/feedback"],
    ["GET", `/api/admin/feedback/${randomUUID()}`],
    ["POST", `/api/admin/feedback/${randomUUID()}/status`],
  ])("%s %s answers 404", async (method, path) => {
    const res = await off.app.request(path, { method });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: "NOT_FOUND", message: "Not found" });
  });
});
