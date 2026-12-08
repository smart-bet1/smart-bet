import { type AdminUser, lastDayWithAccess } from "@smart-bet/contracts";

// What the users screen shows and offers for a row, apart from how it is drawn.

export type UserAction = "resend" | "setLastDay" | "endAccess" | "block" | "unblock";

/** Actions that are confirmed rather than filled in: nothing is sent until the admin confirms. */
export const confirmedActions: ReadonlySet<UserAction> = new Set(["endAccess", "block", "unblock"]);

/**
 * Actions the API can carry out for the row: an unused invite is sent again; a user account
 * gets a new last day, while active can be ended, and is blocked or unblocked. Admins, invited
 * or not, are managed by the operator commands only: their access never ends and the API resends
 * no admin invite.
 */
export function actionsFor(row: AdminUser): readonly UserAction[] {
  if (row.role === "admin") return [];
  switch (row.status) {
    case "invited":
    case "expired":
      return ["resend"];
    case "blocked":
      return ["setLastDay", "unblock"];
    case "active":
      return ["setLastDay", "endAccess", "block"];
    case "accessEnded":
      return ["setLastDay", "block"];
  }
}

/** The row's last day with access, `YYYY-MM-DD` in UTC, or why it has none. */
export function lastDayOf(row: AdminUser): string | "permanent" | "none" {
  if (row.role === "admin") return "permanent";
  return row.accessUntil === null ? "none" : lastDayWithAccess(row.accessUntil);
}

/** Whether the row is an unused invite rather than an account. */
export const isInvite = (row: AdminUser): boolean =>
  row.status === "invited" || row.status === "expired";

/** A row's key: an account and an invite are different things, even with the same ID. */
export const rowKey = (row: AdminUser): string => `${isInvite(row) ? "invite" : "user"}:${row.id}`;

/** Today in UTC, `YYYY-MM-DD`: the earliest last day the API accepts. */
export const todayUtc = (now: Date): string => now.toISOString().slice(0, 10);
