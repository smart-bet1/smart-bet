import { randomUUID } from "node:crypto";
import { adminMeSchema, FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { routePolicy } from "@smart-bet/core";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { afterAll, describe, expect, it } from "vitest";
import { ACCESS_UNTIL, ADMIN_ORIGIN, createTestApp, WEB_ORIGIN } from "./test-access.ts";

// The admin app's API side (docs/adr/007-admin-app.md): GET /api/admin/me decides who may use the
// admin app, and each cookie-authenticated write is bound to the origin of the app it belongs to.

const databaseUrl = loadConfigOrExit().databaseUrl;
const { app, db, access } = createTestApp({ databaseUrl });
afterAll(() => db.$disconnect());

const PASSWORD = "correct horse battery";
// Sign-in is rate-limited per client address, so every request speaks from its own.
const newIp = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join(".")}`;

type Call = { method?: string; cookie?: string; origin?: string; body?: unknown };

const call = (path: string, { method = "POST", cookie, origin, body }: Call = {}) =>
  app.request(path, {
    method,
    headers: {
      "content-type": "application/json",
      [FORWARDED_CLIENT_IP_HEADER]: newIp(),
      ...(origin ? { origin } : {}),
      ...(cookie ? { cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

/** Signs in through the given frontend's origin; Better Auth trusts both. */
async function signedIn(role: "user" | "admin", origin: string) {
  const email = `${randomUUID()}@example.com`;
  const { id } = await access.createAccount({
    email,
    password: PASSWORD,
    role,
    ...(role === "user" ? { accessUntil: ACCESS_UNTIL } : {}),
  });
  const res = await call("/api/auth/sign-in/email", {
    origin,
    body: { email, password: PASSWORD },
  });
  expect(res.status).toBe(200);
  const cookie = res.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  return { id, cookie };
}

const admin = await signedIn("admin", ADMIN_ORIGIN);
const webAdmin = await signedIn("admin", WEB_ORIGIN);
const user = await signedIn("user", WEB_ORIGIN);

const CROSS_ORIGIN = { code: "FORBIDDEN", message: "Cross-origin request refused" };

describe("GET /api/admin/me", () => {
  it("answers an admin with their ID and role", async () => {
    const res = await call("/api/admin/me", { method: "GET", cookie: admin.cookie });
    expect(res.status).toBe(200);
    expect(adminMeSchema.parse(await res.json())).toEqual({ id: admin.id, role: "admin" });
  });

  it("accepts an admin's session from the web origin too: sessions are not bound to one", async () => {
    const res = await call("/api/admin/me", { method: "GET", cookie: webAdmin.cookie });
    expect(res.status).toBe(200);
  });

  it("answers 403 to a user", async () => {
    const res = await call("/api/admin/me", { method: "GET", cookie: user.cookie });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: "FORBIDDEN", message: "Not allowed" });
  });

  it("answers 401 without a session", async () => {
    expect((await call("/api/admin/me", { method: "GET" })).status).toBe(401);
  });
});

// Every cookie-authenticated write outside Better Auth, read from the app's own route table.
const writes = app.routes.flatMap((route) =>
  route.method !== "GET" && routePolicy(route.handler)?.kind === "permission"
    ? [{ method: route.method, path: route.path.replace(/:\w+/g, "x") }]
    : [],
);
const adminWrites = writes.filter(({ path }) => path.startsWith("/api/admin/"));
const webWrites = [
  ...writes.filter(({ path }) => !path.startsWith("/api/admin/")),
  // No write route exists under /api/me yet; the binding covers the whole prefix.
  { method: "POST", path: "/api/me/entitlements" },
];

/** Admin writes that take no body. */
const BODILESS = new Set(["/api/admin/users/x/block", "/api/admin/users/x/unblock"]);

describe("writes bound to an origin", () => {
  it("are found in the route table", () => {
    expect(adminWrites.length).toBeGreaterThan(0);
    expect(webWrites.map(({ path }) => path)).toContain("/api/feedback");
  });

  it.each(adminWrites)("$method $path answers 403 to the web origin", async ({ method, path }) => {
    const res = await call(path, { method, cookie: admin.cookie, origin: WEB_ORIGIN, body: {} });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(CROSS_ORIGIN);
  });

  it.each(adminWrites)(
    "$method $path reaches the route from the admin origin",
    async ({ method, path }) => {
      const res = await call(path, {
        method,
        cookie: admin.cookie,
        origin: ADMIN_ORIGIN,
        body: {},
      });
      // Past the origin check, the route answers for itself: an empty body fails its validation,
      // and a route that takes no body finds no account "x".
      const expected = BODILESS.has(path) ? "USER_NOT_FOUND" : "BAD_REQUEST";
      expect(res.status).toBe(expected === "BAD_REQUEST" ? 400 : 404);
      expect(await res.json()).toMatchObject({ code: expected });
    },
  );

  it.each(webWrites)("$method $path answers 403 to the admin origin", async ({ method, path }) => {
    const res = await call(path, { method, cookie: user.cookie, origin: ADMIN_ORIGIN, body: {} });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(CROSS_ORIGIN);
  });

  it("let a web write through from the web origin", async () => {
    const res = await call("/api/feedback", {
      cookie: user.cookie,
      origin: WEB_ORIGIN,
      body: {
        text: "Работает",
        category: "bug",
        context: {
          url: "/matches",
          filters: { sport: "football" },
          theme: "dark",
          appVersion: "0.0.0+abc1234",
          clientTime: "2026-12-07T15:04:05.678+03:00",
        },
      },
    });
    expect(res.status).toBe(201);
  });
});
