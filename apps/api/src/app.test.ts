import { webFlagsSchema } from "@smart-bet/contracts";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createOpenApiRoutes } from "@smart-bet/core/platform/http";
import { createLogger } from "@smart-bet/core/platform/logger";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { createReadinessProbe } from "./readiness.ts";

const list = {
  newBacktestEngine: { webVisible: true, removeWith: "https://linear.app/smart-bet/issue/SMA-0" },
  newProvider: { webVisible: false, removeWith: "https://linear.app/smart-bet/issue/SMA-0" },
} as const;

const setup = (query: () => Promise<unknown> = async () => {}) =>
  createApp({
    flags: createFlags(list, { newBacktestEngine: true, newProvider: true }),
    log: createLogger({ service: "api", level: "silent" }),
    isReady: createReadinessProbe(query),
    access: { routes: createOpenApiRoutes() },
    entitlements: { routes: createOpenApiRoutes() },
    feedback: { routes: createOpenApiRoutes() },
    matchGrid: { routes: createOpenApiRoutes() },
    dataHealth: { routes: createOpenApiRoutes() },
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
