import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createBoss } from "@smart-bet/core/platform/jobs";
import { createLogger } from "@smart-bet/core/platform/logger";
import { gracefulShutdown } from "@smart-bet/core/platform/shutdown";
import { startHealthProbe } from "./health.ts";

const { databaseUrl, logLevel } = loadConfigOrExit();
const log = createLogger({ service: "worker", level: logLevel });

const boss = createBoss(databaseUrl, log);
try {
  await boss.start();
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
  },
  onError: (err) => log.fatal({ err }, "worker failed to stop cleanly"),
});
log.info("worker started");
