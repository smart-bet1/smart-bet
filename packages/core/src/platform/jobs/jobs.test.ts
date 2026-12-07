import type { Job } from "pg-boss";
import { describe, expect, it, vi } from "vitest";
import { captureLogs } from "../logger/index.ts";
import { defineJob, handleJobs, type JobData, sendJob } from "./jobs.ts";

type Ping = { matchId: string };
const ping = defineJob<Ping>("test-ping");

const fakeJob = (data: JobData<Ping>, id = "job-1"): Job<JobData<Ping>> => ({
  id,
  name: ping.name,
  data,
  expireInSeconds: 60,
  heartbeatSeconds: null,
  retryCount: 0,
  signal: new AbortController().signal,
});

describe("sendJob", () => {
  it("wraps the payload and carries the request ID into the job data", async () => {
    const send = vi.fn(async () => "job-1");
    await sendJob({ send }, ping, { matchId: "m1" }, { requestId: "req-1" });
    expect(send).toHaveBeenCalledWith(
      "test-ping",
      { payload: { matchId: "m1" }, requestId: "req-1" },
      {},
    );
  });

  it("omits the request ID when the job does not come from a request", async () => {
    const send = vi.fn(async () => "job-1");
    await sendJob({ send }, ping, { matchId: "m1" }, {}, { singletonKey: "m1" });
    expect(send).toHaveBeenCalledWith(
      "test-ping",
      { payload: { matchId: "m1" } },
      { singletonKey: "m1" },
    );
  });
});

describe("handleJobs", () => {
  it("runs each job with a logger bound to its job ID, queue and request ID", async () => {
    const { log, records } = captureLogs("worker");
    const handler = vi.fn(async (_payload: Ping, { log: jobLog }: { log: typeof log }) => {
      jobLog.info("handling");
    });

    const results = await handleJobs(
      log,
      ping,
      handler,
    )([fakeJob({ payload: { matchId: "m1" }, requestId: "req-1" })]);

    expect(results).toEqual([{ id: "job-1", status: "completed" }]);
    expect(handler).toHaveBeenCalledWith(
      { matchId: "m1" },
      expect.objectContaining({ jobId: "job-1", requestId: "req-1" }),
    );
    expect(records().map((r) => r.msg)).toEqual(["job started", "handling", "job completed"]);
    for (const record of records()) {
      expect(record).toMatchObject({
        service: "worker",
        jobId: "job-1",
        queue: "test-ping",
        requestId: "req-1",
      });
    }
  });

  it("settles each job of a batch on its own: one failure does not fail the others", async () => {
    const { log, records } = captureLogs("worker");
    const handled: string[] = [];
    const results = await handleJobs(log, ping, async ({ matchId }) => {
      handled.push(matchId);
      if (matchId === "m2") throw new Error("provider timeout");
    })([
      fakeJob({ payload: { matchId: "m1" } }, "job-1"),
      fakeJob({ payload: { matchId: "m2" }, requestId: "req-2" }, "job-2"),
      fakeJob({ payload: { matchId: "m3" } }, "job-3"),
    ]);

    expect(handled).toEqual(["m1", "m2", "m3"]);
    expect(results).toEqual([
      { id: "job-1", status: "completed" },
      { id: "job-2", status: "failed", output: { message: "provider timeout" } },
      { id: "job-3", status: "completed" },
    ]);
    const failed = records().find((r) => r.msg === "job failed");
    expect(failed).toMatchObject({
      level: "error",
      jobId: "job-2",
      requestId: "req-2",
      err: { type: "Error", stack: expect.stringContaining("Error: provider timeout") },
    });
  });

  it("fails only a job with null data and keeps its neighbours", async () => {
    const { log, records } = captureLogs("worker");
    const handled: string[] = [];
    const broken = { ...fakeJob({ payload: { matchId: "x" } }, "job-2"), data: null };

    const results = await handleJobs(log, ping, async ({ matchId }) => {
      handled.push(matchId);
    })([
      fakeJob({ payload: { matchId: "m1" } }, "job-1"),
      broken as unknown as Job<JobData<Ping>>,
      fakeJob({ payload: { matchId: "m3" } }, "job-3"),
    ]);

    expect(handled).toEqual(["m1", "m3"]);
    expect(results.map((r) => [r.id, r.status])).toEqual([
      ["job-1", "completed"],
      ["job-2", "failed"],
      ["job-3", "completed"],
    ]);
    expect(records().find((r) => r.msg === "job failed")).toMatchObject({
      jobId: "job-2",
      queue: "test-ping",
    });
  });

  it("fails a job whose payload is null", async () => {
    const { log } = captureLogs("worker", "silent");
    const handler = vi.fn(async () => {});
    const broken = { ...fakeJob({ payload: { matchId: "x" } }), data: { payload: null } };

    const results = await handleJobs(log, ping, handler)([broken as unknown as Job<JobData<Ping>>]);

    expect(handler).not.toHaveBeenCalled();
    expect(results).toEqual([
      { id: "job-1", status: "failed", output: { message: "job data has no payload" } },
    ]);
  });

  it("redacts the failure message it hands to pg-boss for storage", async () => {
    const { log } = captureLogs("worker", "silent");
    const results = await handleJobs(log, ping, async () => {
      throw new Error("no account for fan@example.com via postgres://app:pw@db/x");
    })([fakeJob({ payload: { matchId: "m1" } })]);

    expect(results[0]?.output).toEqual({
      message: "no account for [Redacted] via postgres://[Redacted]@db/x",
    });
  });
});
