import type { Feature } from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import type { Db } from "../../platform/db/index.ts";
import { type Flags, requireFlag } from "../../platform/flags/index.ts";
import { sameOriginJson } from "../../platform/http/index.ts";
import type { Logger } from "../../platform/logger/index.ts";
import type { Permission } from "../access/index.ts";
import { applyFilter, type FilterAppliedDeps } from "./application/filter-applied.ts";
import { type OverviewSources, readOverview } from "./application/overview.ts";
import { createFilterAppliedRoutes } from "./http/filter-applied.ts";
import { createBetaOverviewRoutes } from "./http/routes.ts";
import { createPrismaFilterUsage } from "./infrastructure/prisma-filter-usage.ts";

type BetaOverviewDeps = {
  flags: Flags;
  log: Logger;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  sources: OverviewSources;
  now?: () => Date;
};

export function createBetaOverview({
  flags,
  log,
  requirePermission,
  sources,
  now = () => new Date(),
}: BetaOverviewDeps) {
  const routes = createBetaOverviewRoutes({
    gates: [requireFlag(flags, "betaOverview"), requireFlag(flags, "accounts")],
    requirePermission,
    read: () => readOverview(sources, now(), log),
  });
  return { routes };
}

export type BetaOverviewClient = ReturnType<typeof createBetaOverview>["routes"];

type FilterUsageDeps = {
  db: Db;
  flags: Flags;
  log: Logger;
  webOrigin: string;
  requirePermission: (permission: Permission) => MiddlewareHandler;
  requireEntitlement: (feature: Feature) => MiddlewareHandler;
  search: FilterAppliedDeps["search"];
  now?: () => Date;
};

export function createFilterUsage({
  db,
  flags,
  log,
  webOrigin,
  requirePermission,
  requireEntitlement,
  search,
  now = () => new Date(),
}: FilterUsageDeps) {
  const { record, count } = createPrismaFilterUsage(db);
  const routes = createFilterAppliedRoutes({
    gates: [
      requireFlag(flags, "betaOverview"),
      requireFlag(flags, "accounts"),
      requireFlag(flags, "matchGrid"),
    ],
    sameOriginJson: sameOriginJson(webOrigin),
    requirePermission,
    requireEntitlement,
    apply: (account, filter) => applyFilter({ now, search, record, log }, account, filter),
  });
  return { routes, count };
}

export type FilterAppliedClient = ReturnType<typeof createFilterUsage>["routes"];
