import { flags as flagList } from "@smart-bet/contracts";
import { createCollectedOddsImport } from "@smart-bet/core";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createDb } from "@smart-bet/core/platform/db";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createBoss, workJobs } from "@smart-bet/core/platform/jobs";
import { createLogger } from "@smart-bet/core/platform/logger";
import { gracefulShutdown } from "@smart-bet/core/platform/shutdown";
import { startHealthProbe } from "./health.ts";
import {
  collectedOddsImportHandler,
  importCollectedOddsJob,
  scheduleCollectedOddsImport,
} from "./import-collected-odds.ts";

const config = loadConfigOrExit();
const { databaseUrl, logLevel } = config;
const log = createLogger({ service: "worker", level: logLevel });

const db = createDb(databaseUrl);
const flags = createFlags(flagList, config.flags);
const collectedOdds = createCollectedOddsImport({ db });

const boss = createBoss(databaseUrl, log);
try {
  await boss.start();
  await scheduleCollectedOddsImport(boss);
  await workJobs(
    boss,
    log,
    importCollectedOddsJob,
    collectedOddsImportHandler({ flags, run: collectedOdds.run }),
  );
} catch (err) {
  log.fatal({ err }, "worker could not connect to PostgreSQL (is `pnpm db:up` running?)");
  process.exit(1);
}

const health = await startHealthProbe().catch((err: unknown) => {
  log.fatal({ err }, "worker could not start the health probe");
  process.exit(1);
});

gracefulShutdown({
  close: async () => {
    const closed = health[Symbol.asyncDispose]();
    // A probe connection should never hold up the job drain.
    health.closeAllConnections();
    await closed;
    // pg-boss defaults to 30s; allow longer jobs to finish before the 50s process deadline.
    await boss.stop({ timeout: 45_000 });
    await db.$disconnect();
  },
  onError: (err) => log.fatal({ err }, "worker failed to stop cleanly"),
});
log.info("worker started");
