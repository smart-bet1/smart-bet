import type { Feature } from "@smart-bet/contracts";
import type { MiddlewareHandler } from "hono";
import type { Db } from "../../platform/db/index.ts";
import { type Flags, requireFlag } from "../../platform/flags/index.ts";
import { sameOriginJson } from "../../platform/http/index.ts";
import type { Permission } from "../access/index.ts";
import {
  deleteSavedFilter,
  listSavedFilters,
  renameSavedFilter,
  saveFilter,
} from "./application/saved-filters.ts";
import { createSavedFilterRoutes } from "./http/routes.ts";
import { createPrismaSavedFilterStore } from "./infrastructure/prisma-saved-filter-store.ts";

// Strategies module (GLOSSARY, "Strategy"): a user's saved sets of filters. So far the saved
// filters of the База grid, without a staking rule; backtests and alerts build on them later.

export type SavedFiltersDeps = {
  db: Db;
  flags: Flags;
  /** The only origin allowed to write saved filters. */
  webOrigin: string;
  /** From the access module. */
  requirePermission: (permission: Permission) => MiddlewareHandler;
  /** From the entitlements module. */
  requireEntitlement: (feature: Feature) => MiddlewareHandler;
  /** From configuration: the most saved filters one user may keep. */
  savedFilterLimit: number;
};

/**
 * The saved filters' API, behind the `savedFilters` flag and the `matchGrid` flag of the grid they
 * are views of.
 */
export function createSavedFilters({
  db,
  flags,
  webOrigin,
  requirePermission,
  requireEntitlement,
  savedFilterLimit,
}: SavedFiltersDeps) {
  const store = createPrismaSavedFilterStore(db);
  const routes = createSavedFilterRoutes({
    flagGates: [requireFlag(flags, "matchGrid"), requireFlag(flags, "savedFilters")],
    sameOriginJson: sameOriginJson(webOrigin),
    requirePermission,
    requireEntitlement,
    save: (filter) => saveFilter({ store, limit: savedFilterLimit }, filter),
    list: (page) => listSavedFilters(store, page),
    rename: (input) => renameSavedFilter(store, input),
    remove: (input) => deleteSavedFilter(store, input),
  });
  return { routes };
}

export type SavedFilters = ReturnType<typeof createSavedFilters>;

/** The saved filter routes' type, for the typed Hono client in web: `hc<SavedFiltersClient>(apiUrl)`. */
export type SavedFiltersClient = SavedFilters["routes"];
