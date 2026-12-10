import { dataHealthSchema } from "@smart-bet/contracts";
import { importCollectedOddsJob } from "@smart-bet/core";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createBoss, defineJob } from "@smart-bet/core/platform/jobs";
import { captureLogs } from "@smart-bet/core/platform/logger";
import { afterAll, describe, expect, it } from "vitest";
import {
  ADMIN_ORIGIN,
  createAccessFixtures,
  createTestApp,
  NOW,
  STALE_AFTER_SECONDS,
} from "./test-access.ts";

// The admin data health report: admins only. Its counts are checked against SQL in
// packages/core (prisma-data-health.int.test.ts); the job states are read from a real pg-boss
// queue here.

const databaseUrl = loadConfigOrExit().databaseUrl;
const testApp = createTestApp({ databaseUrl });
afterAll(() => testApp.db.$disconnect());
const { call, createSignedIn } = await createAccessFixtures(testApp, "dataHealth", ADMIN_ORIGIN);

const PATH = "/api/admin/data-health";
const get = (cookie?: string) =>
  call(PATH, { method: "GET", contentType: null, ...(cookie ? { cookie } : {}) });

describe("GET /api/admin/data-health", () => {
  it("gives an admin the report, with every data job", async () => {
    const admin = await createSignedIn("admin");
    const res = await get(admin.cookie);
    expect(res.status).toBe(200);
    const report = dataHealthSchema.parse(await res.json());
    expect(report.asOf).toBe(NOW.toISOString());
    expect(report.todayFrom).toBe("2026-12-07T00:00:00.000Z");
    expect(report.jobs.map((job) => job.name)).toContain(importCollectedOddsJob.name);
    expect(report.freshness.staleAfterSeconds).toBe(STALE_AFTER_SECONDS);
  });

  it("refuses a user with 403", async () => {
    const user = await createSignedIn("user");
    const res = await get(user.cookie);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "FORBIDDEN" });
  });

  it("answers 401 without a session", async () => {
    expect((await get()).status).toBe(401);
  });

  it("is not found while accounts are off", async () => {
    const off = createTestApp({ databaseUrl, accounts: false });
    try {
      const res = await off.app.request(PATH);
      expect(res.status).toBe(404);
    } finally {
      await off.db.$disconnect();
    }
  });
});

describe("the job states", () => {
  it("shows a data job's last success, last failure and next scheduled run", async () => {
    const { log } = captureLogs("worker", "silent");
    const boss = createBoss(databaseUrl, log);
    // Unique queues per run, so jobs of an earlier run are never read.
    const job = defineJob(`test-status-${crypto.randomUUID()}`, { kind: "data" });
    const missing = defineJob(`test-status-missing-${crypto.randomUUID()}`, { kind: "data" });
    const jobsApp = createTestApp({ databaseUrl, dataJobs: [job, missing] });
    const { name } = job;

    await boss.start();
    try {
      await boss.createQueue(name, { retryLimit: 0 });
      await boss.schedule(name, "10 * * * *", {}, { tz: "UTC" });

      // Each job is fetched and settled one after the other, so the failure is the latest run.
      const settle = async (outcome: "complete" | "fail") => {
        await boss.send(name, {});
        const [sent] = await boss.fetch(name);
        if (!sent) throw new Error("no job fetched");
        if (outcome === "complete") await boss.complete(name, sent.id);
        else await boss.fail(name, sent.id, { message: "collector unreachable" });
      };
      await settle("complete");
      await settle("fail");

      const admin = await createSignedIn("admin");
      const res = await jobsApp.app.request(PATH, { headers: { cookie: admin.cookie } });
      expect(res.status).toBe(200);
      const [status, absent] = dataHealthSchema.parse(await res.json()).jobs;

      expect(status).toMatchObject({
        name,
        registered: true,
        lastSuccess: { at: expect.any(String), durationMs: expect.any(Number) },
        lastFailure: { at: expect.any(String), error: "collector unreachable" },
        // The first occurrence of minute 10 after the test clock, 2026-12-07T12:00Z.
        nextRunAt: "2026-12-07T12:10:00.000Z",
      });
      expect(Date.parse(status?.lastFailure?.at ?? "")).toBeGreaterThanOrEqual(
        Date.parse(status?.lastSuccess?.at ?? ""),
      );
      expect(absent).toEqual({
        name: missing.name,
        registered: false,
        lastSuccess: null,
        lastFailure: null,
        nextRunAt: null,
      });
    } finally {
      await boss.unschedule(name);
      await boss.deleteQueue(name);
      await boss.stop();
      await jobsApp.db.$disconnect();
    }
  });
});
