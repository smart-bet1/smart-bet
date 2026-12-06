import { PgBoss } from "pg-boss";

export function createBoss(databaseUrl: string): PgBoss {
  const boss = new PgBoss(databaseUrl);
  boss.on("error", (error) => console.error("pg-boss error", error));
  return boss;
}
