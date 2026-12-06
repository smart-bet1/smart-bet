import type { Job } from "pg-boss";
import { describe, expect, it, vi } from "vitest";
import { createLogger } from "../logger/index.ts";
import { defineJob, handleJobs, type JobData, sendJob } from "./jobs.ts";

type Ping = { matchId: string };
const ping = defineJob<Ping>("test-ping");

function capture() {
  const chunks: string[] = [];
  const log = createLogger({
    service: "worker",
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
    const { log, records } = capture();
    const handler = vi.fn(async (_payload: Ping, { log: jobLog }: { log: typeof log }) => {
      jobLog.info("handling");
    });

    await handleJobs(
      log,
      ping,
      handler,
    )([fakeJob({ payload: { matchId: "m1" }, requestId: "req-1" })]);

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

  it("logs a failure with its stack and rethrows it so pg-boss retries", async () => {
    const { log, records } = capture();
    const failing = handleJobs(log, ping, async () => {
      throw new Error("provider timeout");
    });

    await expect(failing([fakeJob({ payload: { matchId: "m1" } })])).rejects.toThrow(
      "provider timeout",
    );
    const failed = records().find((r) => r.msg === "job failed");
    expect(failed).toMatchObject({
      level: "error",
      jobId: "job-1",
      err: { type: "Error", stack: expect.stringContaining("Error: provider timeout") },
    });
    expect(failed).not.toHaveProperty("requestId");
  });
});
