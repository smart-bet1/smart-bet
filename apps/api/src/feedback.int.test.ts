import { randomUUID } from "node:crypto";
import {
  FEEDBACK_TEXT_MAX_LENGTH,
  FEEDBACK_URL_MAX_LENGTH,
  FORWARDED_CLIENT_IP_HEADER,
} from "@smart-bet/contracts";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { afterAll, describe, expect, it } from "vitest";
import { ACCESS_UNTIL, createTestApp, NOW, WEB_ORIGIN } from "./test-access.ts";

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
  return { id, cookie };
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

describe("reading feedback through the API", () => {
  // Write-only until the admin inbox (SMA-42): no user, admins included, can read any of it.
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

describe("while the accounts flag is off", () => {
  const off = createTestApp({ databaseUrl, accounts: false });
  afterAll(() => off.db.$disconnect());

  it("POST /api/feedback answers 404", async () => {
    const res = await off.app.request("/api/feedback", { method: "POST" });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: "NOT_FOUND", message: "Not found" });
  });
});
