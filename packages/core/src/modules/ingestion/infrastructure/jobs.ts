import type { JobInsert, PgBoss } from "pg-boss";
import { z } from "zod";
import { defineJob, type JobData, workJobs } from "../../../platform/jobs/index.ts";
import type { Logger } from "../../../platform/logger/index.ts";
import { type IngestionStore, ingestDay, type OddsProvider } from "../application/ingest-day.ts";
import { archiveDates, day, dayOffset } from "../domain/observation.ts";

const dayPayload = z.object({ date: z.iso.date(), kind: z.enum(["archive", "refresh"]) });
const ingestJob = defineJob<z.infer<typeof dayPayload>>("odds-ingest-day");
const refreshJob = defineJob<Record<string, never>>("odds-refresh-calendar");

export async function registerIngestionJobs(
  boss: PgBoss,
  log: Logger,
  provider: OddsProvider,
  store: IngestionStore,
  now: () => Date = () => new Date(),
) {
  await boss.createQueue(ingestJob.name, {
    policy: "exclusive",
    retryLimit: 4,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 900,
  });
  await boss.createQueue(refreshJob.name, { policy: "exclusive", retryLimit: 4 });

  function enqueue(dates: readonly string[], kind: z.infer<typeof dayPayload>["kind"]) {
    const jobs: JobInsert<JobData<z.infer<typeof dayPayload>>>[] = dates.map((date) => ({
      singletonKey: `${provider.name}:${kind}:${date}`,
      group: { id: provider.name },
      priority: kind === "refresh" ? 10 : 0,
      data: { payload: { date, kind } },
    }));
    return boss.insert(ingestJob.name, jobs, { returnId: true });
  }

  async function refresh() {
    const end = day(now());
    await enqueue([dayOffset(end, -1), end, dayOffset(end, 1)], "refresh");

    const dates = archiveDates(end);
    const first = dates[0];
    if (!first) return;
    const completed = new Set(await store.completedArchiveDays(provider.name, first, end));
    const remaining = dates.filter((date) => !completed.has(date)).reverse();
    if (remaining.length === 0) return;
    const enqueued = await enqueue(remaining, "archive");
    log.info(
      { provider: provider.name, start: first, endExclusive: end, enqueued: enqueued?.length ?? 0 },
      "odds archive jobs queued",
    );
  }

  await workJobs(
    boss,
    log,
    ingestJob,
    async (payload, context) => {
      const { date, kind } = dayPayload.parse(payload);
      const counts = await ingestDay(provider, store, date, kind, context.jobId, context.signal);
      context.log.info(
        { ...counts, provider: provider.name, date, kind },
        "odds ingestion recorded",
      );
    },
    { groupConcurrency: 1 },
  );
  await workJobs(boss, log, refreshJob, refresh);
  await boss.schedule(refreshJob.name, "0 * * * *", { payload: {} }, { missed: "once", tz: "UTC" });

  await refresh();
}
