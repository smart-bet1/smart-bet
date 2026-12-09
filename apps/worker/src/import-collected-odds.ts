import type { ImportSummary } from "@smart-bet/core";
import type { Flags } from "@smart-bet/core/platform/flags";
import { type createBoss, defineJob, type JobHandler } from "@smart-bet/core/platform/jobs";
import type { Logger } from "@smart-bet/core/platform/logger";

// The hourly import from odds-collector (docs/adr/011-odds-collector-ingestion.md).

export const importCollectedOddsJob = defineJob<Record<string, never>>(
  "fixtures.import-collected-odds",
);

// The collector refreshes at minute 0; minute 10 picks up what that refresh stored.
const SCHEDULE = "10 * * * *";

export async function scheduleCollectedOddsImport(
  boss: Pick<ReturnType<typeof createBoss>, "createQueue" | "schedule">,
) {
  // "exclusive": at most one import queued or running; a slow one is not stacked up behind.
  await boss.createQueue(importCollectedOddsJob.name, { policy: "exclusive" });
  await boss.schedule(
    importCollectedOddsJob.name,
    SCHEDULE,
    { payload: {} },
    { tz: "UTC", missed: "once" },
  );
}

/** Does nothing while the flag is off (ADR-004, "Feature flags end to end"). */
export const collectedOddsImportHandler =
  (deps: {
    flags: Flags;
    run: (log: Logger) => Promise<ImportSummary>;
  }): JobHandler<Record<string, never>> =>
  async (_payload, { log }) => {
    if (!(await deps.flags.isOn("importCollectedOdds"))) {
      log.info("collected odds import is off (FLAG_IMPORT_COLLECTED_ODDS)");
      return;
    }
    log.info(await deps.run(log), "collected odds imported");
  };
