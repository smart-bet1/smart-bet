import { expect, it } from "vitest";
import { loadConfigOrExit } from "../config/index.ts";
import { captureLogs } from "../logger/index.ts";
import { createBoss, defineJob, sendJob, workJobs } from "./jobs.ts";

it("settles each job of a real pg-boss batch on its own", async () => {
  const { log } = captureLogs("worker", "silent");
  const boss = createBoss(loadConfigOrExit().databaseUrl, log);
  // A unique queue per run, so a job left over from an earlier run is never picked up.
  const job = defineJob<{ n: number }>(`test-batch-${crypto.randomUUID()}`);

  await boss.start();
  try {
    await boss.createQueue(job.name);
    // No retries, so the failed job ends in "failed" at once instead of "retry".
    const ids = await Promise.all(
      [1, 2, 3].map((n) => sendJob(boss, job, { n }, {}, { retryLimit: 0 })),
    );
    const failing = ids[1] as string;

    let handled = 0;
    let allHandled!: () => void;
    const done = new Promise<void>((resolve) => {
      allHandled = resolve;
    });
    await workJobs(
      boss,
      log,
      job,
      async ({ n }) => {
        handled += 1;
        if (handled === 3) allHandled();
        if (n === 2) throw new Error("no account for fan@example.com");
      },
      { batchSize: 3, pollingIntervalSeconds: 0.5 },
    );
    await done;

    // Settlement is written after the handler returns, so wait until no job is active.
    const state = (id: string) => boss.getJobById(job.name, id);
    await expect
      .poll(
        async () => (await Promise.all(ids.map((id) => state(id as string)))).map((j) => j?.state),
        {
          timeout: 5_000,
        },
      )
      .toEqual(["completed", "failed", "completed"]);
    expect(handled).toBe(3);
    expect((await state(failing))?.output).toEqual({ message: "no account for [Redacted]" });
    await boss.offWork(job.name);
  } finally {
    await boss.deleteQueue(job.name);
    await boss.stop();
  }
});
