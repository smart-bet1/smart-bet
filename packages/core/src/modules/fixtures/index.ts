import type { Feature } from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import type { Db } from "../../platform/db/index.ts";
import { type Flags, requireFlag } from "../../platform/flags/index.ts";
import type { Logger } from "../../platform/logger/index.ts";
import type { Permission } from "../access/index.ts";
import { importCollectedOdds } from "./application/import-collected-odds.ts";
import { searchMatches, summarizeMatches } from "./application/match-grid.ts";
import { createMatchRoutes } from "./http/routes.ts";
import { createOddsCollectorReader } from "./infrastructure/odds-collector/reader.ts";
import { createCollectedOddsStore } from "./infrastructure/odds-collector/store.ts";
import { createPrismaFixtureRecords } from "./infrastructure/prisma-fixture-records.ts";
import { createPrismaMatchGrid } from "./infrastructure/prisma-match-grid.ts";

// Fixtures module: championships, teams, fixtures, results and pre-match prices imported from
// odds-collector (docs/adr/011-odds-collector-ingestion.md), and the one rule for which of them
// an analytical read may see.

export type { ImportSummary } from "./application/import-collected-odds.ts";
export {
  type GridFilter,
  type GridPage,
  listMatchGrid,
  type MatchGridReader,
} from "./application/match-grid.ts";
export type {
  FixtureRecords,
  KnownPrice,
  KnownResult,
  Visibility,
} from "./application/ports.ts";
/** For the import: the one stored form of a market's line. */
export { canonicalLine } from "./domain/line.ts";
export {
  GRID_COLUMNS,
  type GridColumn,
  type GridCursor,
  type GridRow,
  oddsFilterWindow,
  type PriceWindow,
} from "./domain/match-grid.ts";
/** Exact twins, for any read that compares a match's prices with given odds. */
export {
  countTwins,
  isTwin,
  isTwinPrice,
  truncateOdds,
  twinFilters,
  twinWindow,
} from "./domain/twins.ts";
export {
  collectedOddsImportHandler,
  importCollectedOddsJob,
  scheduleCollectedOddsImport,
} from "./jobs/import-collected-odds.ts";

export type FixturesDeps = { db: Db };

export function createFixtures({ db }: FixturesDeps) {
  const source = createOddsCollectorReader(db);
  const store = createCollectedOddsStore(db);
  return {
    records: createPrismaFixtureRecords(db),
    grid: createPrismaMatchGrid(db),
    /** The import from the ingestion service; the worker runs it as a job. */
    collectedOdds: {
      run: (log: Logger) => importCollectedOdds({ source, store, now: () => new Date(), log }),
    },
  };
}

export type Fixtures = ReturnType<typeof createFixtures>;

export type MatchGridDeps = {
  db: Db;
  flags: Flags;
  /** From the access module. */
  requirePermission: (permission: Permission) => MiddlewareHandler;
  /** From the entitlements module. */
  requireEntitlement: (feature: Feature) => MiddlewareHandler;
  /** From configuration, returned with every page. */
  smallSampleThreshold: number;
  /** Now: the default asOf of a search, and the latest asOf it accepts. */
  now?: () => Date;
};

/** The match grid's API, behind the `matchGrid` flag (ADR-011, "Delivery"). */
export function createMatchGrid({
  db,
  flags,
  requirePermission,
  requireEntitlement,
  smallSampleThreshold,
  now = () => new Date(),
}: MatchGridDeps) {
  const reader = createPrismaMatchGrid(db);
  const routes = createMatchRoutes({
    flagGate: requireFlag(flags, "matchGrid"),
    requirePermission,
    requireEntitlement,
    search: (search) => searchMatches({ reader }, search),
    summarize: (filters) => summarizeMatches({ reader, smallSampleThreshold }, filters),
    now,
    smallSampleThreshold,
  });
  return { routes };
}

export type MatchGrid = ReturnType<typeof createMatchGrid>;

/** The match grid routes' type, for the typed Hono client in web: `hc<MatchGridClient>(apiUrl)`. */
export type MatchGridClient = MatchGrid["routes"];
