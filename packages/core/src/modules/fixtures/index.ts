import type { Db } from "../../platform/db/index.ts";
import type { Logger } from "../../platform/logger/index.ts";
import { importCollectedOdds } from "./application/import-collected-odds.ts";
import { createOddsCollectorReader } from "./infrastructure/odds-collector/reader.ts";
import { createCollectedOddsStore } from "./infrastructure/odds-collector/store.ts";
import { createPrismaFixtureRecords } from "./infrastructure/prisma-fixture-records.ts";

// Fixtures module: championships, teams, fixtures, results and pre-match prices imported from
// odds-collector (docs/adr/011-odds-collector-ingestion.md), and the one rule for which of them
// an analytical read may see.

export type { ImportSummary } from "./application/import-collected-odds.ts";
export type {
  FixtureRecords,
  KnownPrice,
  KnownResult,
  Visibility,
} from "./application/ports.ts";
/** For the import: the one stored form of a market's line. */
export { canonicalLine } from "./domain/line.ts";
export {
  collectedOddsImportHandler,
  importCollectedOddsJob,
  scheduleCollectedOddsImport,
} from "./jobs/import-collected-odds.ts";

export type FixturesDeps = { db: Db };

export function createFixtures({ db }: FixturesDeps) {
  return { records: createPrismaFixtureRecords(db) };
}

export type Fixtures = ReturnType<typeof createFixtures>;

/** The import from the ingestion service (docs/adr/011-odds-collector-ingestion.md). */
export function createCollectedOddsImport({ db }: { db: Db }) {
  const source = createOddsCollectorReader(db);
  const store = createCollectedOddsStore(db);
  return {
    run: (log: Logger) => importCollectedOdds({ source, store, now: () => new Date(), log }),
  };
}
