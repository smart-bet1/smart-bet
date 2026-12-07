import { expect, it } from "vitest";
import { loadConfigOrExit } from "../config/index.ts";
import { createLogger } from "../logger/index.ts";
import { createBoss } from "./jobs.ts";

it("starts pg-boss, which creates its schema, and stops cleanly", async () => {
  const boss = createBoss(
    loadConfigOrExit().databaseUrl,
    createLogger({ service: "test", level: "silent" }),
  );
  await boss.start();
  try {
    const { rows } = await boss
      .getDb()
      .executeSql("SELECT 1 FROM information_schema.schemata WHERE schema_name = 'pgboss'");
    expect(rows).toHaveLength(1);
  } finally {
    await boss.stop();
  }
});
