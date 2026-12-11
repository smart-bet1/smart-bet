import { flags as flagList } from "@smart-bet/contracts";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createOpenApiRoutes } from "@smart-bet/core/platform/http";
import { createBoss, defineJob, sendJob, workJobs } from "@smart-bet/core/platform/jobs";
import { captureLogs } from "@smart-bet/core/platform/logger";
import { expect, it } from "vitest";
import { createApp } from "./app.ts";
import { ADMIN_ORIGIN } from "./test-access.ts";

const noAccess = { routes: createOpenApiRoutes() };

it("an API request that enqueues a job yields API and worker lines with one request ID", async () => {
  const api = captureLogs("api");
  const worker = captureLogs("worker");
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
    await workJobs(
      boss,
      worker.log,
      ping,
      async (payload, { log }) => {
        log.info(
          { email: payload.email, db: new URL("postgres://app:url-pw@db:5432/x") },
          "pinged",
        );
        done();
      },
      { pollingIntervalSeconds: 0.5 },
    );

    // Test-only route: the API has no real job yet.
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

    const apiRecords = api.records();
    const workerRecords = worker.records();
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
    expect(workerRecords.find((r) => r.msg === "pinged")).toMatchObject({
      email: "[Redacted]",
      db: "postgres://[Redacted]@db:5432/x",
    });
  } finally {
    await boss.offWork(ping.name);
    await boss.deleteQueue(ping.name);
    await boss.stop();
  }
});
