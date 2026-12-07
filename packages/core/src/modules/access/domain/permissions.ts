// Roles grant permissions; code checks permissions, never role names (ADR-003, "Users, Access and
// Billing"). This map is the one place that says what each role may do: a new role or permission
// is one change here.

export const roles = ["user", "admin"] as const;
export type Role = (typeof roles)[number];

export const permissions = [
  /** Read one's own account, e.g. which features it may use. */
  "account.read",
  /** Access that never ends: no access-until date applies (entitlements module). */
  "access.permanent",
  "users.invite",
  "feedback.create",
  /** Use the admin app at all; each admin route still checks its own permission. */
  "admin.access",
] as const;
export type Permission = (typeof permissions)[number];

const granted: Readonly<Record<Role, readonly Permission[]>> = {
  user: ["account.read", "feedback.create"],
  admin: ["account.read", "access.permanent", "users.invite", "feedback.create", "admin.access"],
};

export const hasPermission = (role: Role, permission: Permission): boolean =>
  granted[role].includes(permission);

/** Every permission the role grants, in the order of `permissions`. */
export const permissionsOf = (role: Role): Permission[] =>
  permissions.filter((permission) => hasPermission(role, permission));

export const isRole = (value: unknown): value is Role =>
  typeof value === "string" && (roles as readonly string[]).includes(value);
