import { createFlags } from "@smart-bet/core/platform/flags";
import { defineJob, handleJobs, type JobData, sendJob } from "@smart-bet/core/platform/jobs";
import { createLogger } from "@smart-bet/core/platform/logger";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";

function capture(service: string) {
  const chunks: string[] = [];
  const log = createLogger({
    service,
    level: "info",
    destination: { write: (chunk) => void chunks.push(chunk) },
  });
  const records = () =>
    chunks
      .join("")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  return { log, records };
}

function setup() {
  const api = capture("api");
  const app = createApp({ flags: createFlags({}, {}), log: api.log });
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
    expect(await res.json()).toEqual({ code: "internal_error", message: "Internal server error" });
    const failed = records().find((r) => r.msg === "request failed");
    expect(failed).toMatchObject({
      level: "error",
      requestId: "req-err",
      path: "/boom",
      err: { stack: expect.stringContaining("Error: kaboom") },
    });
    expect(records().find((r) => r.msg === "request completed")).toMatchObject({ status: 500 });
  });
});

describe("request ID propagation to jobs", () => {
  it("gives the API line and the worker lines of one enqueued job the same request ID", async () => {
    const { app, records: apiRecords } = setup();
    const worker = capture("worker");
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
