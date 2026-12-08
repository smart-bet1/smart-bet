import type { Db } from "../../platform/db/index.ts";
import { type Flags, requireFlag } from "../../platform/flags/index.ts";
import { sameOriginJson } from "../../platform/http/index.ts";
import type { Access } from "../access/index.ts";
import {
  type ChangeAccessInput,
  changeAccess,
  checkEntitlement,
  entitlementsOf,
  listUsers,
} from "./application/entitlements.ts";
import type { Clock } from "./application/ports.ts";
import { createRequireEntitlement } from "./http/policy.ts";
import { createEntitlementRoutes } from "./http/routes.ts";
import { createPrismaEntitlementStore } from "./infrastructure/prisma-entitlement-store.ts";

// Entitlements module: which features a user may use now (ADR-003, "Users, Access and Billing").
// v1 has one rule, the per-user access-until date; plans will extend it here. Routes that serve
// product data declare `requireEntitlement(feature)` after their permission; no other code
// decides access.

export {
  type AccessChangeProblem,
  AccessChangeRefused,
} from "./application/entitlements.ts";
export type { AccessAuditEntry } from "./application/ports.ts";
export type { AccessChange } from "./domain/entitlement.ts";
export {
  ACCESS_EXPIRED,
  needsEntitlement,
  noEntitlement,
  type RouteEntitlement,
  routeEntitlement,
} from "./http/policy.ts";

export type EntitlementsDeps = {
  db: Db;
  flags: Flags;
  requirePermission: Access["requirePermission"];
  /** Accounts and pending invites, for the admin users screen. */
  listAccounts: Access["listAccounts"];
  /** The only origin allowed to send cookie-authenticated writes, outside /api/admin/*. */
  webOrigin: string;
  /** The only origin allowed to send cookie-authenticated writes to /api/admin/*. */
  adminOrigin: string;
  now?: Clock;
};

export function createEntitlements({
  db,
  flags,
  requirePermission,
  listAccounts,
  webOrigin,
  adminOrigin,
  now = () => new Date(),
}: EntitlementsDeps) {
  const deps = { store: createPrismaEntitlementStore(db), now };

  const requireEntitlement = createRequireEntitlement((user, feature) =>
    checkEntitlement(deps, user, feature),
  );

  const routes = createEntitlementRoutes({
    flagGate: requireFlag(flags, "accounts"),
    sameOriginJson: sameOriginJson(webOrigin),
    adminSameOriginJson: sameOriginJson(adminOrigin),
    requirePermission,
    entitlementsOf: (user) => entitlementsOf(deps, user),
    listUsers: (page) => listUsers({ listAccounts, now }, page),
    // The same use case as the operator command, with the signed-in admin as the actor.
    changeAccess: (input) => changeAccess(deps, input),
  });

  /**
   * Operator command: gives a user's access a new end date or ends it, with an audit record in
   * the same transaction. The admin area does the same through its route.
   */
  const changeUserAccess = (input: { email: string; change: ChangeAccessInput["change"] }) =>
    changeAccess(deps, { ...input, actorId: null });

  return { routes, requireEntitlement, changeAccess: changeUserAccess };
}

export type Entitlements = ReturnType<typeof createEntitlements>;

/** The entitlements routes' type, for the typed Hono client in web: `hc<EntitlementsClient>()`. */
export type EntitlementsClient = Entitlements["routes"];
