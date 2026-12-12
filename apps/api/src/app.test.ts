import { webFlagsSchema } from "@smart-bet/contracts";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createOpenApiRoutes } from "@smart-bet/core/platform/http";
import { createLogger } from "@smart-bet/core/platform/logger";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { createReadinessProbe } from "./readiness.ts";
import { ADMIN_ORIGIN, createTestApp, WEB_ORIGIN } from "./test-access.ts";

const list = {
  newBacktestEngine: { webVisible: true, removeWith: "https://linear.app/smart-bet/issue/SMA-0" },
  newProvider: { webVisible: false, removeWith: "https://linear.app/smart-bet/issue/SMA-0" },
} as const;

const setup = (query: () => Promise<unknown> = async () => {}) =>
  createApp({
    flags: createFlags(list, { newBacktestEngine: true, newProvider: true }),
    adminOrigin: ADMIN_ORIGIN,
    log: createLogger({ service: "api", level: "silent" }),
    isReady: createReadinessProbe(query),
    access: { routes: createOpenApiRoutes() },
    entitlements: { routes: createOpenApiRoutes() },
    feedback: { routes: createOpenApiRoutes() },
    matchGrid: { routes: createOpenApiRoutes() },
    dataHealth: { routes: createOpenApiRoutes() },
    betaOverview: { routes: createOpenApiRoutes() },
    filterUsage: { routes: createOpenApiRoutes() },
    savedFilters: { routes: createOpenApiRoutes() },
  });

describe("GET /health", () => {
  it("reports that the API is up without querying the database", async () => {
    const query = vi.fn().mockRejectedValue(new Error("Database offline"));
    const app = setup(query);
    const res = await app.request("/health");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
    expect(query).not.toHaveBeenCalled();
  });
});

describe("admin origin policy", () => {
  // These requests terminate without querying the database.
  const databaseUrl = "postgres://none@localhost:1/none";

  it.each([
    "/api/admin/invites",
    "/api/admin/users/test/access",
    "/api/admin/feedback/test/status",
  ])("returns 404 before checking origin for disabled POST %s", async (path) => {
    const { app } = createTestApp({ databaseUrl, accounts: false });
    const res = await app.request(path, { method: "POST" });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: "NOT_FOUND", message: "Not found" });
  });

  it("checks independent admin writes without inheriting the access flag, and leaves reads alone", async () => {
    const { modules } = createTestApp({ databaseUrl, accounts: false });
    const path = "/api/admin/independent";
    const routes = createOpenApiRoutes();
    routes.get(path, (c) => c.text("read"));
    routes.post(path, (c) => c.text("write"));
    const app = createApp({
      flags: createFlags(list, {}),
      adminOrigin: ADMIN_ORIGIN,
      log: createLogger({ service: "api", level: "silent" }),
      isReady: async () => true,
      ...modules,
      dataHealth: { routes },
    });
    const post = (headers: Record<string, string>) =>
      app.request(path, { method: "POST", headers });

    expect((await app.request(path)).status).toBe(200);
    expect((await post({ "content-type": "application/json" })).status).toBe(403);
    expect((await post({ origin: WEB_ORIGIN, "content-type": "application/json" })).status).toBe(
      403,
    );
    expect((await post({ origin: ADMIN_ORIGIN, "content-type": "text/plain" })).status).toBe(415);
    const accepted = await post({ origin: ADMIN_ORIGIN, "content-type": "application/json" });
    expect(accepted.status).toBe(200);
    expect(await accepted.text()).toBe("write");
  });
});

describe("GET /ready", () => {
  it("reports readiness after a successful query", async () => {
    const query = vi.fn().mockResolvedValue(undefined);
    const res = await setup(query).request("/ready");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
    expect(query).toHaveBeenCalledOnce();
  });

  it("reports failure without exposing database errors and retries on the next probe", async () => {
    const query = vi.fn().mockRejectedValueOnce(new Error("Database offline"));
    const app = setup(query);
    const res = await app.request("/ready");

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ code: "SERVICE_UNAVAILABLE", message: "API not ready" });
    expect((await app.request("/ready")).status).toBe(200);
  });

  it("returns 503 within the deadline without accumulating queries", async () => {
    vi.useFakeTimers();
    try {
      const pending = Promise.withResolvers<void>();
      const query = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined);
      const app = setup(query);
      const first = app.request("/ready");
      const second = app.request("/ready");
      await vi.advanceTimersByTimeAsync(1_000);

      expect((await first).status).toBe(503);
      expect((await second).status).toBe(503);
      expect((await app.request("/ready")).status).toBe(503);
      expect(query).toHaveBeenCalledOnce();

      pending.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect((await app.request("/ready")).status).toBe(200);
      expect(query).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("GET /flags", () => {
  it("returns only web-visible flags, in the shared contract shape", async () => {
    const res = await setup().request("/flags");

    expect(res.status).toBe(200);
    expect(webFlagsSchema.parse(await res.json())).toEqual({ newBacktestEngine: true });
  });
});
