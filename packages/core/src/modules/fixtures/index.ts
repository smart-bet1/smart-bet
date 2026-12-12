import {
  DATA_HEALTH_REFUSALS_LIMIT,
  type Feature,
  MATCH_GRID_PAGE_DEFAULT,
  type MatchSummaryQuery,
} from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import type { Db } from "../../platform/db/index.ts";
import { type Flags, requireFlag } from "../../platform/flags/index.ts";
import type { JobDefinition } from "../../platform/jobs/index.ts";
import type { Logger } from "../../platform/logger/index.ts";
import type { Permission } from "../access/index.ts";
import { freshnessOf, readDataHealth } from "./application/data-health.ts";
import { importCollectedOdds } from "./application/import-collected-odds.ts";
import {
  countTwinMatches,
  matchFiltersOf,
  searchMatches,
  summarizeMatches,
  type TwinCount,
} from "./application/match-grid.ts";
import { createDataHealthRoutes } from "./http/data-health-routes.ts";
import { createMatchRoutes } from "./http/routes.ts";
import { createOddsCollectorReader } from "./infrastructure/odds-collector/reader.ts";
import { createCollectedOddsStore } from "./infrastructure/odds-collector/store.ts";
import { createPgBossDataJobs } from "./infrastructure/pg-boss-data-jobs.ts";
import {
  createPrismaDataHealth,
  newestSuccessfulImport,
} from "./infrastructure/prisma-data-health.ts";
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
  type TwinCount,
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
export {
  collectedOddsImportHandler,
  importCollectedOddsJob,
  scheduleCollectedOddsImport,
} from "./jobs/import-collected-odds.ts";

export type FixturesDeps = { db: Db; useCollectorRead?: boolean };

export function createFixtures({ db, useCollectorRead = false }: FixturesDeps) {
  const source = createOddsCollectorReader(db);
  const store = createCollectedOddsStore(db);
  return {
    records: createPrismaFixtureRecords(db, useCollectorRead),
    grid: createPrismaMatchGrid(db, useCollectorRead),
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
  /** Now: the default asOf of a search, and the latest asOf it accepts. */
  now?: () => Date;
};

/** The match grid's API, behind the `matchGrid` flag (ADR-011, "Delivery"). */
export function createMatchGrid({
  db,
  flags,
  requirePermission,
  requireEntitlement,
  now = () => new Date(),
}: MatchGridDeps) {
  const reader = async () => createPrismaMatchGrid(db, await flags.isOn("collectorReadContract"));
  const routes = createMatchRoutes({
    flagGate: requireFlag(flags, "matchGrid"),
    requirePermission,
    requireEntitlement,
    search: async (search) => searchMatches({ reader: await reader() }, search),
    summarize: async (filters) => summarizeMatches({ reader: await reader() }, filters),
    now,
  });
  return {
    routes,
    /** Read a first page for another use case, using the same search as the grid route. */
    searchFirstPage: async (query: MatchSummaryQuery, asOf: Date) =>
      searchMatches(
        { reader: await reader() },
        { ...matchFiltersOf(query, asOf), limit: MATCH_GRID_PAGE_DEFAULT },
      ),
    /**
     * How many settled matches are exact twins of the given odds as of `asOf`: the same read as
     * a twins search, counted. Rejects with a TypeError on an invalid value or market set, or
     * an asOf later than now.
     */
    countTwins: async (count: TwinCount) =>
      countTwinMatches({ reader: await reader(), now }, count),
  };
}

export type MatchGrid = ReturnType<typeof createMatchGrid>;

/** The match grid routes' type, for the typed Hono client in web: `hc<MatchGridClient>(apiUrl)`. */
export type MatchGridClient = MatchGrid["routes"];

export type DataHealthDeps = {
  db: Db;
  flags: Flags;
  /** From the access module. */
  requirePermission: (permission: Permission) => MiddlewareHandler;
  /** Every job marked as a data job (`dataJobsIn` from platform/jobs), in the order shown. */
  dataJobs: readonly JobDefinition<object>[];
  /** From configuration: imported data older than this is stale. */
  staleAfterSeconds: number;
  now?: () => Date;
};

/** The admin data health screen's API: data jobs, table counts and the import log. */
export function createDataHealth({
  db,
  flags,
  requirePermission,
  dataJobs,
  staleAfterSeconds,
  now = () => new Date(),
}: DataHealthDeps) {
  const deps = {
    jobs: createPgBossDataJobs(
      db,
      dataJobs.map((job) => job.name),
    ),
    staleAfterSeconds,
    refusalsLimit: DATA_HEALTH_REFUSALS_LIMIT,
  };
  const routes = createDataHealthRoutes({
    flagGate: requireFlag(flags, "accounts"),
    requirePermission,
    read: async () =>
      readDataHealth(
        {
          ...deps,
          store: createPrismaDataHealth(db, await flags.isOn("collectorReadContract")),
        },
        now(),
      ),
  });
  return {
    routes,
    readFreshness: async (at: Date) =>
      freshnessOf(
        await newestSuccessfulImport(db, await flags.isOn("collectorReadContract")),
        at,
        staleAfterSeconds,
      ),
  };
}

export type DataHealthApi = ReturnType<typeof createDataHealth>;

/** The data health route's type, for the typed Hono client in admin. */
export type DataHealthClient = DataHealthApi["routes"];
