// Roles grant permissions; code checks permissions, never role names (ADR-003, "Users, Access and
// Billing"). This map is the one place that says what each role may do: a new role or permission
// is one change here.

export const roles = ["user", "admin"] as const;
export type Role = (typeof roles)[number];

export const permissions = ["users.invite", "feedback.create", "feedback.read"] as const;
export type Permission = (typeof permissions)[number];

const granted: Readonly<Record<Role, readonly Permission[]>> = {
  user: ["feedback.create"],
  admin: ["users.invite", "feedback.create", "feedback.read"],
};

export const hasPermission = (role: Role, permission: Permission): boolean =>
  granted[role].includes(permission);

export const isRole = (value: unknown): value is Role =>
  typeof value === "string" && (roles as readonly string[]).includes(value);
