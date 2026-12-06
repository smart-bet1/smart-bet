import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createBoss, defineJob, handleJobs, sendJob } from "@smart-bet/core/platform/jobs";
import { createLogger } from "@smart-bet/core/platform/logger";
import { expect, it } from "vitest";
import { createApp } from "./app.ts";

function capture(service: string) {
  const chunks: string[] = [];
  const log = createLogger({
    service,
    level: "info",
    destination: { write: (chunk) => void chunks.push(chunk) },
  });
  const lines = () => chunks.join("").split("\n").filter(Boolean);
  return { log, lines };
}

it("an API request that enqueues a job yields API and worker lines with one request ID", async () => {
  const api = capture("api");
  const worker = capture("worker");
  const boss = createBoss(loadConfigOrExit().databaseUrl, worker.log);
  // A unique queue per run, so a job left over from an earlier run is never picked up.
  const ping = defineJob<{ email: string }>(`test-request-id-${crypto.randomUUID()}`);

  await boss.start();
  try {
    await boss.createQueue(ping.name);
    let done!: () => void;
    const handled = new Promise<void>((resolve) => {
      done = resolve;
    });
    await boss.work(
      ping.name,
      { pollingIntervalSeconds: 0.5 },
      handleJobs(worker.log, ping, async (payload, { log }) => {
        log.info({ email: payload.email }, "pinged");
        done();
      }),
    );

    // Test-only route: the API has no real job yet.
    const app = createApp({ flags: createFlags({}, {}), log: api.log });
    app.post("/enqueue", async (c) => {
      const jobId = await sendJob(
        boss,
        ping,
        { email: "fan@example.com" },
        { requestId: c.get("requestId") },
      );
      c.get("log").info({ jobId }, "job enqueued");
      return c.json({ jobId }, 202);
    });

    const res = await app.request("/enqueue", {
      method: "POST",
      headers: { "x-request-id": "it-req-1" },
    });
    expect(res.status).toBe(202);
    expect(res.headers.get("x-request-id")).toBe("it-req-1");
    await handled;
    await boss.offWork(ping.name);

    const apiRecords = api.lines().map((line) => JSON.parse(line) as Record<string, unknown>);
    const workerRecords = worker.lines().map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(apiRecords.map((r) => [r.service, r.requestId, r.msg])).toEqual([
      ["api", "it-req-1", "job enqueued"],
      ["api", "it-req-1", "request completed"],
    ]);
    const { jobId } = (await res.json()) as { jobId: string };
    expect(workerRecords.map((r) => [r.service, r.requestId, r.jobId, r.msg])).toEqual(
      expect.arrayContaining([
        ["worker", "it-req-1", jobId, "job started"],
        ["worker", "it-req-1", jobId, "pinged"],
      ]),
    );
    expect(workerRecords.find((r) => r.msg === "pinged")).toMatchObject({ email: "[Redacted]" });
  } finally {
    await boss.deleteQueue(ping.name);
    await boss.stop();
  }
});
