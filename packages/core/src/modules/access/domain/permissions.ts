// Roles grant permissions; code checks permissions, never role names (ADR-003, "Users, Access and
// Billing"). This map is the one place that says what each role may do. A new permission is one
// change here; a new role also needs its entry in `roles` (packages/contracts) and in the Prisma
// `Role` enum, with a migration.

import { type Role, roles } from "@smart-bet/contracts";

// The list lives in contracts, so the admin app knows the same roles.
export { type Role, roles };

export const permissions = [
  /** Read one's own account, e.g. which features it may use. */
  "account.read",
  /** Access that never ends: no access-until date applies (entitlements module). */
  "access.permanent",
  "users.invite",
  /** List accounts and pending invites (admin users screen). */
  "users.read",
  /** Give a user's access a new last day, or end it (entitlements module). */
  "users.manageAccess",
  /** Block a user, so they cannot sign in, and unblock them. */
  "users.block",
  /** Read the product's data: matches, odds and their statistics; entitlements decide until when. */
  "data.read",
  "feedback.create",
  /** Read beta testers' feedback reports (admin feedback inbox). */
  "feedback.read",
  /** Change a feedback report's status. */
  "feedback.manage",
  /** Read the audit log of admin actions and access changes (admin area). */
  "audit.read",
  /** Use the admin app at all; each admin route still checks its own permission. */
  "admin.access",
  /** Read the state of data jobs, table counts and the import log (admin data health screen). */
  "data.health",
] as const;
export type Permission = (typeof permissions)[number];

const granted: Readonly<Record<Role, readonly Permission[]>> = {
  user: ["account.read", "data.read", "feedback.create"],
  admin: [
    "account.read",
    "access.permanent",
    "users.invite",
    "users.read",
    "users.manageAccess",
    "users.block",
    "data.read",
    "feedback.create",
    "feedback.read",
    "feedback.manage",
    "audit.read",
    "admin.access",
    "data.health",
  ],
};

export const hasPermission = (role: Role, permission: Permission): boolean =>
  granted[role].includes(permission);

export const isRole = (value: unknown): value is Role =>
  typeof value === "string" && (roles as readonly string[]).includes(value);
