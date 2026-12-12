import { flags as flagList } from "@smart-bet/contracts";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createOpenApiRoutes } from "@smart-bet/core/platform/http";
import { defineJob, handleJobs, type JobData, sendJob } from "@smart-bet/core/platform/jobs";
import { captureLogs } from "@smart-bet/core/platform/logger";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { errorHandler, loggablePath } from "./request-context.ts";
import { ADMIN_ORIGIN } from "./test-access.ts";

const noAccess = { routes: createOpenApiRoutes() };

function setup() {
  const api = captureLogs("api");
  const app = createApp({
    flags: createFlags(flagList, {}),
    adminOrigin: ADMIN_ORIGIN,
    log: api.log,
    isReady: async () => true,
    access: noAccess,
    entitlements: noAccess,
    feedback: noAccess,
    matchGrid: noAccess,
    dataHealth: noAccess,
    betaOverview: noAccess,
    filterUsage: noAccess,
    savedFilters: noAccess,
  });
  return { app, records: api.records };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("request ID", () => {
  it("generates one, returns it and logs the request with it", async () => {
    const { app, records } = setup();
    const res = await app.request("/health");

    const id = res.headers.get("x-request-id");
    expect(id).toMatch(UUID);
    expect(records()).toEqual([
      expect.objectContaining({
        level: "info",
        service: "api",
        requestId: id,
        method: "GET",
        path: "/health",
        status: 200,
        durationMs: expect.any(Number),
        msg: "request completed",
      }),
    ]);
  });

  it("keeps a safe incoming x-request-id", async () => {
    const { app, records } = setup();
    const res = await app.request("/health", { headers: { "x-request-id": "web-1a2B_c=" } });
    expect(res.headers.get("x-request-id")).toBe("web-1a2B_c=");
    expect(records()[0]).toMatchObject({ requestId: "web-1a2B_c=" });
  });

  it.each([
    ["too long", "a".repeat(129)],
    ["unsafe characters", 'x"},{"level":"fatal'],
    ["spaces", "a b"],
  ])("replaces an incoming x-request-id with %s", async (_why, incoming) => {
    const { app } = setup();
    const res = await app.request("/health", { headers: { "x-request-id": incoming } });
    expect(res.headers.get("x-request-id")).toMatch(UUID);
  });
});

describe("errors", () => {
  it("logs the stack with the request ID and answers 500 in the standard shape", async () => {
    const { app, records } = setup();
    app.get("/boom", () => {
      throw new Error("kaboom");
    });

    const res = await app.request("/boom", { headers: { "x-request-id": "req-err" } });

    expect(res.status).toBe(500);
    expect(res.headers.get("x-request-id")).toBe("req-err");
    expect(await res.json()).toEqual({ code: "INTERNAL_ERROR", message: "Internal server error" });
    const failed = records().find((r) => r.msg === "request failed");
    expect(failed).toMatchObject({
      level: "error",
      requestId: "req-err",
      path: "/boom",
      err: { stack: expect.stringContaining("Error: kaboom") },
    });
    expect(records().find((r) => r.msg === "request completed")).toMatchObject({ status: 500 });
  });

  it.each([
    [400, "BAD_REQUEST"],
    [401, "UNAUTHORIZED"],
    [403, "FORBIDDEN"],
    [404, "NOT_FOUND"],
    [418, "HTTP_418"],
  ] as const)("maps an HTTPException %i to code %s, without an error log", async (status, code) => {
    const { app, records } = setup();
    app.get("/http", () => {
      throw new HTTPException(status, { message: "nope" });
    });

    const res = await app.request("/http");

    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ code, message: "nope" });
    expect(records().some((r) => r.level === "error")).toBe(false);
  });

  it("falls back to the root logger when the error comes before the request logger", async () => {
    const { log, records } = captureLogs("api");
    const app = new Hono();
    app.onError(errorHandler(log));
    app.get("/early", () => {
      throw new Error("early");
    });

    const res = await app.request("/early");

    expect(res.status).toBe(500);
    expect(records()).toEqual([expect.objectContaining({ level: "error", msg: "request failed" })]);
  });

  it("logs a 5xx HTTPException and hides its message", async () => {
    const { app, records } = setup();
    app.get("/http", () => {
      throw new HTTPException(503, { message: "db pool exhausted" });
    });

    const res = await app.request("/http");

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      code: "SERVICE_UNAVAILABLE",
      message: "Internal server error",
    });
    expect(records().find((r) => r.msg === "request failed")).toMatchObject({ level: "error" });
  });
});

describe("request ID propagation to jobs", () => {
  it("fast unit version with a fake pg-boss: API and worker lines share the request ID", async () => {
    const { app, records: apiRecords } = setup();
    const worker = captureLogs("worker");
    const ping = defineJob<{ n: number }>("test-ping");
    const sent: { name: string; data: object }[] = [];
    const boss = {
      send: vi.fn(async (name: string, data: object) => {
        sent.push({ name, data });
        return "job-42";
      }),
    };
    // Test-only route: the API has no real job yet.
    app.post("/enqueue", async (c) => {
      await sendJob(boss, ping, { n: 1 }, { requestId: c.get("requestId") });
      return c.body(null, 202);
    });

    const res = await app.request("/enqueue", { method: "POST" });
    const requestId = res.headers.get("x-request-id");
    await handleJobs(worker.log, ping, async (_payload, { log }) => {
      log.info("pinged");
    })(
      sent.map(({ name, data }) => ({
        id: "job-42",
        name,
        data: data as JobData<{ n: number }>,
        expireInSeconds: 60,
        heartbeatSeconds: null,
        retryCount: 0,
        signal: new AbortController().signal,
      })),
    );

    expect(requestId).toMatch(UUID);
    expect(apiRecords()).toEqual([expect.objectContaining({ requestId, path: "/enqueue" })]);
    expect(worker.records().map((r) => [r.msg, r.requestId, r.jobId])).toEqual([
      ["job started", requestId, "job-42"],
      ["pinged", requestId, "job-42"],
      ["job completed", requestId, "job-42"],
    ]);
  });
});

describe("token paths", () => {
  it("never logs a reset token from Better Auth's link path", async () => {
    const { app, records } = setup();
    app.get("/api/auth/reset-password/:token", () => {
      throw new Error("kaboom");
    });

    await app.request("/api/auth/reset-password/abc123secret?callbackURL=x");

    expect(JSON.stringify(records())).not.toContain("abc123secret");
    expect(records().map((r) => r.path)).toEqual([
      "/api/auth/reset-password/[Redacted]",
      "/api/auth/reset-password/[Redacted]",
    ]);
  });

  it.each([
    ["/api/auth/reset-password/tok", "/api/auth/reset-password/[Redacted]"],
    ["/api/auth/Reset-Password/tok/more", "/api/auth/Reset-Password/[Redacted]/more"],
    ["//api/auth/reset-password/tok", "//api/auth/reset-password/[Redacted]"],
    ["/api/auth/reset-password%2Ftok", "/api/auth/reset-password%2F[Redacted]"],
    ["/api/auth/reset-password//tok", "/api/auth/reset-password//[Redacted]"],
    ["/api/auth/reset-password", "/api/auth/reset-password"],
    ["/api/admin/users/42/block", "/api/admin/users/42/block"],
  ])("logs %s as %s", (path, logged) => {
    expect(loggablePath(path)).toBe(logged);
  });
});
