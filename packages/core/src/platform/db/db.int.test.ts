import { afterAll, expect, it } from "vitest";
import { loadConfigOrExit } from "../config/index.ts";
import { createDb } from "./db.ts";

const db = createDb(loadConfigOrExit().databaseUrl);
afterAll(() => db.$disconnect());

it("connects and sees the baseline migration applied", async () => {
  const rows = await db.$queryRaw<{ migration_name: string }[]>`
    SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL`;

  expect(rows.map((row) => row.migration_name)).toContainEqual(expect.stringMatching(/_baseline$/));
});

it("runs its sessions in UTC", async () => {
  const rows = await db.$queryRaw<{ TimeZone: string }[]>`SHOW TimeZone`;

  expect(rows).toEqual([{ TimeZone: "UTC" }]);
});
