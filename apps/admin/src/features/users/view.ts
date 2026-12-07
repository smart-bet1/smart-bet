import { type AdminUser, lastDayWithAccess } from "@smart-bet/contracts";

// What the users screen shows and offers for a row, apart from how it is drawn.

export type UserAction = "resend" | "setLastDay" | "endAccess";

/**
 * Actions the API can carry out for the row: an unused invite is sent again; a user account
 * gets a new last day, and while active can be ended. Admins, invited or not, are managed by the
 * operator commands only: their access never ends and the API resends no admin invite.
 */
export function actionsFor(row: AdminUser): readonly UserAction[] {
  if (row.role === "admin") return [];
  if (row.status === "invited" || row.status === "expired") return ["resend"];
  return row.status === "active" ? ["setLastDay", "endAccess"] : ["setLastDay"];
}

/** The row's last day with access, `YYYY-MM-DD` in UTC, or why it has none. */
export function lastDayOf(row: AdminUser): string | "permanent" | "none" {
  if (row.role === "admin") return "permanent";
  return row.accessUntil === null ? "none" : lastDayWithAccess(row.accessUntil);
}

/** A row's key: an account and an invite are different things, even with the same ID. */
export const rowKey = (row: AdminUser): string =>
  `${row.status === "invited" || row.status === "expired" ? "invite" : "user"}:${row.id}`;

/** Today in UTC, `YYYY-MM-DD`: the earliest last day the API accepts. */
export const todayUtc = (now: Date): string => now.toISOString().slice(0, 10);
