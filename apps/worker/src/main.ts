import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { createBoss } from "./boss.ts";

const { databaseUrl } = loadConfigOrExit();

const boss = createBoss(databaseUrl);
try {
  await boss.start();
} catch (error) {
  console.error("worker could not connect to PostgreSQL (is `pnpm db:up` running?)", error);
  process.exit(1);
}
console.log("worker started");

let stopping = false;
const shutdown = () => {
  if (stopping) return;
  stopping = true;
  boss.stop().then(
    () => process.exit(0),
    (error: unknown) => {
      console.error("worker failed to stop cleanly", error);
      process.exit(1);
    },
  );
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
