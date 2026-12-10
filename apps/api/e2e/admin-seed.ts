// Test tooling, not shipped (.dockerignore): seeds the admin end-to-end tests' data into the test
// database before their API starts: an admin, and the import job's queue with one succeeded and
// then one failed run. Started by apps/admin/playwright.config.ts:
// `node e2e/admin-seed.ts --seed '<JSON>'` with the `adminSeed` values that config exports.
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { flags as flagList } from "@smart-bet/contracts";
import { createAccess, importCollectedOddsJob, scheduleCollectedOddsImport } from "@smart-bet/core";
import { loadAccessConfigOrExit, loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createDb } from "@smart-bet/core/platform/db";
import { createFlags } from "@smart-bet/core/platform/flags";
import { createBoss } from "@smart-bet/core/platform/jobs";
import { createLogger } from "@smart-bet/core/platform/logger";
import { unconfiguredMailer } from "@smart-bet/core/platform/mail";

type Seed = { admin: { email: string; password: string }; jobError: string };

const config = loadConfigOrExit();
// Never the development database: a seeded failure would mix with the real import's state.
if (new URL(config.databaseUrl).pathname !== "/smartbet_test") {
  console.error("admin-seed writes only to the smartbet_test database");
  process.exit(2);
}
const { values } = parseArgs({ options: { seed: { type: "string" } } });
const seed = JSON.parse(values.seed ?? "null") as Seed | null;
if (seed === null || !seed.admin?.email || !seed.jobError) {
  console.error("admin-seed needs --seed with an admin and a job error");
  process.exit(2);
}

const log = createLogger({ service: "e2e-seed", level: config.logLevel });
const db = createDb(config.databaseUrl);
const access = createAccess({
  db,
  config: loadAccessConfigOrExit(),
  flags: createFlags(flagList, config.flags),
  mailer: unconfiguredMailer,
  log,
});
// start() still installs the schema, but runs no cron pass that could queue an import before the
// seed's own job (the queue holds one at a time) and no maintenance pass.
const boss = createBoss(config.databaseUrl, log, { schedule: false, supervise: false });
const { name } = importCollectedOddsJob;

/** Runs one job of the queue to the end: fetched, then completed or failed after `ms`. */
async function runOnce(outcome: "complete" | "fail", ms: number) {
  // No retries, so the failure is final at once.
  if ((await boss.send(name, { payload: {} }, { retryLimit: 0 })) === null)
    throw new Error("the queue refused the job: another one is still queued");
  const [job] = await boss.fetch(name);
  if (!job) throw new Error("no job to fetch");
  await sleep(ms);
  if (outcome === "complete") await boss.complete(name, job.id);
  else await boss.fail(name, job.id, { message: seed?.jobError });
}

try {
  if ((await db.user.count({ where: { email: seed.admin.email } })) === 0)
    await access.createAccount({ ...seed.admin, role: "admin" });
  await boss.start();
  // The queue and schedule as the worker registers them; runs of earlier test runs go first.
  await scheduleCollectedOddsImport(boss);
  await boss.deleteAllJobs(name);
  await runOnce("complete", 1_200);
  await runOnce("fail", 300);
  log.info("admin e2e data seeded");
} catch (error) {
  log.error({ err: error }, "admin e2e data not seeded");
  process.exitCode = 1;
} finally {
  await boss.stop();
  await db.$disconnect();
}
