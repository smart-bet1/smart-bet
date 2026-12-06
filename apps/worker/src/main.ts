import { PgBoss } from "pg-boss";

// Validated configuration replaces this process.env read in the config task.
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  // Lets `pnpm dev` run before a local database exists; jobs need one.
  console.warn("worker idle: DATABASE_URL is not set, so no job queue is started");
  setInterval(() => {}, 1 << 30);
} else {
  const boss = new PgBoss(databaseUrl);
  boss.on("error", (error) => console.error("pg-boss error", error));
  await boss.start();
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
}
