import type { Flags } from "../../../platform/flags/index.ts";
import { type createBoss, defineJob, type JobHandler } from "../../../platform/jobs/index.ts";
import type { Logger } from "../../../platform/logger/index.ts";
import type { ImportSummary } from "../application/import-collected-odds.ts";

// The hourly import from odds-collector (docs/adr/011-odds-collector-ingestion.md). Like http/,
// an inbound adapter: it checks the flag and calls one use case; the worker wires it.

export const importCollectedOddsJob = defineJob<Record<string, never>>(
  "fixtures.import-collected-odds",
  { kind: "data" },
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
