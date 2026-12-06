import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createBoss } from "@smart-bet/core/platform/jobs";
import { createLogger } from "@smart-bet/core/platform/logger";

const { databaseUrl, logLevel } = loadConfigOrExit();
const log = createLogger({ service: "worker", level: logLevel });

const boss = createBoss(databaseUrl, log);
try {
  await boss.start();
} catch (err) {
  log.fatal({ err }, "worker could not connect to PostgreSQL (is `pnpm db:up` running?)");
  process.exit(1);
}
log.info("worker started");

let stopping = false;
const shutdown = () => {
  if (stopping) return;
  stopping = true;
  boss.stop().then(
    () => process.exit(0),
    (err: unknown) => {
      log.fatal({ err }, "worker failed to stop cleanly");
      process.exit(1);
    },
  );
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
