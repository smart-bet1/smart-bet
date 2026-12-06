import { loadConfigOrExit } from "@smart-bet/core/platform/config";
import { expect, it } from "vitest";
import { createBoss } from "./boss.ts";

it("starts pg-boss, which creates its schema, and stops cleanly", async () => {
  const boss = createBoss(loadConfigOrExit().databaseUrl);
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
