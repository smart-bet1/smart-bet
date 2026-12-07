import type { Feature, UserStatus } from "@smart-bet/contracts";

// Who may use what, now (ADR-003, "Users, Access and Billing": feature access is decided in one
// place). v1 has one rule for every feature: access lasts until the user's access-until date.
// Plans will change this file, not the routes that ask it.

export type Holder = {
  /** The holder's role grants access that never ends (admins). */
  permanent: boolean;
  /** The first moment without access; null means none was granted. */
  accessUntil: Date | null;
};

export type Decision = { ok: true } | { ok: false; reason: "expired" };

/** Deny by default: without a permanent role or a future access-until date, nothing is open. */
const hasAccess = (holder: Holder, now: Date): boolean =>
  holder.permanent || (holder.accessUntil !== null && now.getTime() < holder.accessUntil.getTime());

/** Whether the holder may use the feature now. Every feature follows the access date in v1. */
export const decide = (holder: Holder, _feature: Feature, now: Date): Decision =>
  hasAccess(holder, now) ? { ok: true } : { ok: false, reason: "expired" };

/** A change an operator makes to a user's access: a new end date, or ending it now. */
export type AccessChange = { kind: "until"; until: Date } | { kind: "end" };

export type ChangeProblem = "permanent" | "inPast" | "alreadyEnded";

/** The new access-until date, or why the change is refused. */
export const applyChange = (
  holder: Holder,
  change: AccessChange,
  now: Date,
): { ok: true; accessUntil: Date } | { ok: false; problem: ChangeProblem } => {
  if (holder.permanent) return { ok: false, problem: "permanent" };
  if (change.kind === "until")
    return change.until.getTime() > now.getTime()
      ? { ok: true, accessUntil: change.until }
      : { ok: false, problem: "inPast" };
  return hasAccess(holder, now)
    ? { ok: true, accessUntil: now }
    : { ok: false, problem: "alreadyEnded" };
};

/**
 * Where an entry of the users screen stands: an unused invite is `invited` until its link expires
 * and `expired` from then on; a blocked account is `blocked`, whatever its date; any other
 * account is `active` while it has access and `accessEnded` after. The one place this is decided.
 */
export const statusOf = (
  entry: ({ kind: "user"; blocked: boolean } | { kind: "invite"; expiresAt: Date }) & Holder,
  now: Date,
): UserStatus => {
  if (entry.kind === "invite")
    return now.getTime() < entry.expiresAt.getTime() ? "invited" : "expired";
  if (entry.blocked) return "blocked";
  return hasAccess(entry, now) ? "active" : "accessEnded";
};
