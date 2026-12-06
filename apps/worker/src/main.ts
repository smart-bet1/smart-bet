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

  const shutdown = async () => {
    await boss.stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
