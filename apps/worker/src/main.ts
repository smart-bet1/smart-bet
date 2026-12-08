import {
  createIngestionStore,
  createPrimaTipsProvider,
  registerIngestionJobs,
} from "@smart-bet/core";
import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createDb } from "@smart-bet/core/platform/db";
import { createBoss } from "@smart-bet/core/platform/jobs";
import { createLogger } from "@smart-bet/core/platform/logger";

const { databaseUrl, logLevel, flags } = loadConfigOrExit();
const log = createLogger({ service: "worker", level: logLevel });
const boss = createBoss(databaseUrl, log);
const db = flags.oddsIngestion ? createDb(databaseUrl) : undefined;

try {
  await boss.start();
  if (db) {
    await registerIngestionJobs(boss, log, createPrimaTipsProvider(), createIngestionStore(db));
  }
} catch (err) {
  log.fatal({ err }, "worker could not start");
  await Promise.allSettled([boss.stop(), db?.$disconnect()]);
  process.exit(1);
}
log.info({ oddsIngestion: flags.oddsIngestion }, "worker started");

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  try {
    await boss.stop();
    await db?.$disconnect();
  } catch (err) {
    log.fatal({ err }, "worker failed to stop cleanly");
    process.exitCode = 1;
  }
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
