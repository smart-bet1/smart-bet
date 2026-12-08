import type { JobInsert, PgBoss } from "pg-boss";
import { z } from "zod";
import { defineJob, type JobData, workJobs } from "../../../platform/jobs/index.ts";
import type { Logger } from "../../../platform/logger/index.ts";
import { type IngestionStore, ingestDay, type OddsProvider } from "../application/ingest-day.ts";
import { archiveDates, day, dayOffset } from "../domain/observation.ts";

const dayPayload = z.object({ date: z.iso.date(), kind: z.enum(["archive", "refresh"]) });
const refreshJob = defineJob<Record<string, never>>("odds-refresh-calendar");

export async function registerIngestionJobs(
  boss: PgBoss,
  log: Logger,
  provider: OddsProvider,
  store: IngestionStore,
  {
    enabled,
    now = () => new Date(),
    archiveDate,
  }: {
    enabled: () => Promise<boolean>;
    now?: () => Date;
    archiveDate?: string | undefined;
  },
) {
  if (archiveDate && archiveDate >= day(now()))
    throw new Error("Odds pilot archive date must be in the past");
  const ingestJob = defineJob<z.infer<typeof dayPayload>>(
    archiveDate ? `odds-ingest-pilot-${provider.name}-${archiveDate}` : "odds-ingest-day",
  );
  await boss.createQueue(ingestJob.name, {
    policy: "exclusive",
    retryLimit: 4,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 900,
  });

  function dayJobs(
    dates: readonly string[],
    kind: z.infer<typeof dayPayload>["kind"],
  ): JobInsert<JobData<z.infer<typeof dayPayload>>>[] {
    return dates.map((date) => ({
      singletonKey: `${provider.name}:${kind}:${date}`,
      group: { id: provider.name },
      priority: kind === "refresh" ? 10 : 0,
      data: { payload: { date, kind } },
    }));
  }

  async function refresh() {
    if (!(await enabled())) return;
    const end = day(now());
    const recent = dayJobs([dayOffset(end, -1), end, dayOffset(end, 1)], "refresh");
    const dates = archiveDates(end);
    const first = dates[0] ?? end;
    const completed = new Set(await store.completedArchiveDays(provider.name, first, end));
    const remaining = dates.filter((date) => !completed.has(date)).reverse();
    await boss.insert(ingestJob.name, [...recent, ...dayJobs(remaining, "archive")]);
    if (remaining.length > 0) {
      log.info(
        { provider: provider.name, start: first, endExclusive: end, remaining: remaining.length },
        "odds archive jobs queued",
      );
    }
  }

  await workJobs(
    boss,
    log,
    ingestJob,
    async (payload, context) => {
      if (!(await enabled())) return;
      const { date, kind } = dayPayload.parse(payload);
      if (archiveDate && (kind !== "archive" || date !== archiveDate))
        throw new Error("Unexpected date or job kind in the odds pilot queue");
      const counts = await ingestDay(provider, store, date, kind, context.jobId, context.signal);
      context.log.info(
        { ...counts, provider: provider.name, date, kind },
        "odds ingestion recorded",
      );
    },
    { groupConcurrency: 1 },
  );
  if (archiveDate) {
    if ((await enabled()) && !(await store.archiveDayComplete(provider.name, archiveDate))) {
      await boss.insert(ingestJob.name, dayJobs([archiveDate], "archive"));
    }
    return;
  }
  await boss.createQueue(refreshJob.name, { policy: "exclusive", retryLimit: 4 });
  await workJobs(boss, log, refreshJob, refresh);
  await boss.schedule(refreshJob.name, "0 * * * *", { payload: {} }, { missed: "once", tz: "UTC" });

  await refresh();
}
