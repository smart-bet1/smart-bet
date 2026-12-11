import type { MiddlewareHandler } from "hono";
import { type Flags, requireFlag } from "../../platform/flags/index.ts";
import type { Logger } from "../../platform/logger/index.ts";
import type { Permission } from "../access/index.ts";
import { type OverviewSources, readOverview } from "./application/overview.ts";
import { createBetaOverviewRoutes } from "./http/routes.ts";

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
