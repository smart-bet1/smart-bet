import type { Db } from "../../platform/db/index.ts";
import { createPrismaFixtureRecords } from "./infrastructure/prisma-fixture-records.ts";

// Fixtures module: championships, teams, fixtures, results and pre-match prices imported from
// odds-collector (docs/adr/011-odds-collector-ingestion.md), and the one rule for which of them
// an analytical read may see.

export type {
  FixtureRecords,
  KnownPrice,
  KnownResult,
  Visibility,
} from "./application/ports.ts";

/** For the import: the one stored form of a market's line. */
export { canonicalLine } from "./domain/line.ts";

export type FixturesDeps = { db: Db };

export function createFixtures({ db }: FixturesDeps) {
  return { records: createPrismaFixtureRecords(db) };
}

export type Fixtures = ReturnType<typeof createFixtures>;
