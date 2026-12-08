import { z } from "zod";
import { accessUntilDateSchema } from "./entitlements.ts";

// The admin app (docs/adr/007-admin-app.md). Shared with apps/admin, which shows a page only after
// the API confirmed that the signed-in user may use it.

/** Roles an account can have; the access module's permission map covers exactly these. */
export const roles = ["user", "admin"] as const;
export type Role = (typeof roles)[number];

/** Response of GET /api/admin/me: the signed-in admin, as far as authorization is concerned. */
export const adminMeSchema = z.object({
  id: z.string(),
  role: z.enum(roles),
});
export type AdminMe = z.infer<typeof adminMeSchema>;

// --- Users screen ---

/**
 * Where an account stands: `active` while it may use the product, `accessEnded` after its
 * access-until date, `blocked` while an admin has blocked it, whatever its date. An unused invite
 * whose address has no account yet is `invited` while its link works and `expired` after.
 * Derived in one place, the entitlements module.
 */
export const userStatuses = ["active", "accessEnded", "blocked", "invited", "expired"] as const;
export type UserStatus = (typeof userStatuses)[number];

/** `<createdAt ISO instant>_<id>` of the last row of a page: the next page starts after it. */
export const usersCursorSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z_[\w-]{1,100}$/, "expected a cursor")
  .transform((cursor) => {
    const split = cursor.indexOf("_");
    return { createdAt: new Date(cursor.slice(0, split)), id: cursor.slice(split + 1) };
  })
  .refine(({ createdAt }) => !Number.isNaN(createdAt.getTime()), "expected a cursor");

export const usersCursor = (row: { createdAt: string; id: string }): string =>
  `${row.createdAt}_${row.id}`;

export const USERS_PAGE_MAX = 100;
export const USERS_PAGE_DEFAULT = 50;

/** Query of GET /api/admin/users. */
export const usersQuerySchema = z.object({
  cursor: usersCursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(USERS_PAGE_MAX).optional(),
});

/**
 * One row of the users screen: an account, or the newest unused invite of an address that has no
 * account yet.
 */
export const adminUserSchema = z.object({
  /** The account's ID, or for status `invited` or `expired` the invite's. */
  id: z.string(),
  email: z.string(),
  role: z.enum(roles),
  /** The stored exclusive instant; null when none applies (permanent role, or never set). */
  accessUntil: z.iso.datetime().nullable(),
  status: z.enum(userStatuses),
  /** When the invite link stops working; null for an account. */
  expiresAt: z.iso.datetime().nullable(),
  /** Email of the admin who sent the invite; null for the operator commands. */
  invitedBy: z.string().nullable(),
  createdAt: z.iso.datetime(),
  /** Since when the account is blocked; null when it is not, and for an invite. */
  blockedAt: z.iso.datetime().nullable(),
  /** The account's last successful sign-in; null before the first, and for an invite. */
  lastSignInAt: z.iso.datetime().nullable(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;

/** Response of GET /api/admin/users: newest first; nextCursor is null on the last page. */
export const usersPageSchema = z.object({
  users: z.array(adminUserSchema),
  nextCursor: z.string().nullable(),
});
export type UsersPage = z.infer<typeof usersPageSchema>;

/** Body of POST /api/admin/users/{id}/access: a new last day with access (UTC), or end it now. */
export const accessChangeRequestSchema = z.union([
  z.strictObject({ until: accessUntilDateSchema }),
  z.strictObject({ end: z.literal(true) }),
]);
export type AccessChangeRequest = z.input<typeof accessChangeRequestSchema>;

/** Response of POST /api/admin/users/{id}/access: the new stored access-until instant. */
export const accessChangeResponseSchema = z.object({
  id: z.string(),
  accessUntil: z.iso.datetime(),
});
export type AccessChangeResponse = z.infer<typeof accessChangeResponseSchema>;

/** Response of POST /api/admin/users/{id}/block and /unblock: since when it is blocked, if it is. */
export const blockResponseSchema = z.object({
  id: z.string(),
  blockedAt: z.iso.datetime().nullable(),
});
export type BlockResponse = z.infer<typeof blockResponseSchema>;
