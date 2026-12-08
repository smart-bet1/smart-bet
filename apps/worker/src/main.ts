import { flags as flagList } from "@smart-bet/contracts";
import { loadConfigOrExit, loadOddsIngestionConfigOrExit } from "@smart-bet/core/platform/config";
import type { Db } from "@smart-bet/core/platform/db";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createBoss } from "@smart-bet/core/platform/jobs";
import { createLogger } from "@smart-bet/core/platform/logger";

const config = loadConfigOrExit();
const { databaseUrl, logLevel } = config;
const flags = createFlags(flagList, config.flags);
const ingestionEnabled = () => flags.isOn("oddsIngestion");
const log = createLogger({ service: "worker", level: logLevel });
const boss = createBoss(databaseUrl, log);
const oddsIngestion = await ingestionEnabled();
let db: Db | undefined;

try {
  await boss.start();
  if (oddsIngestion) {
    const { createDb } = await import("@smart-bet/core/platform/db");
    const {
      createIngestionStore,
      createOddsHistoryProvider,
      createPrimaTipsProvider,
      createSgoddsProvider,
      registerIngestionJobs,
    } = await import("@smart-bet/core/ingestion");
    const { provider, archiveDate } = loadOddsIngestionConfigOrExit();
    const providers = {
      primatips: createPrimaTipsProvider,
      "odds-history": createOddsHistoryProvider,
      sgodds: createSgoddsProvider,
    };
    db = createDb(databaseUrl);
    await registerIngestionJobs(boss, log, providers[provider](), createIngestionStore(db), {
      enabled: ingestionEnabled,
      archiveDate,
    });
  }
} catch (err) {
  log.fatal({ err }, "worker could not start");
  await Promise.allSettled([boss.stop(), db?.$disconnect()]);
  process.exit(1);
}
log.info({ oddsIngestion }, "worker started");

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
