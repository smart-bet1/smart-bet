import type { Invite } from "../domain/invite.ts";
import type { Role } from "../domain/permissions.ts";

// Interfaces this module's use cases need; infrastructure/ implements them.

/** Flat JSON: what changed, as before and after values. */
export type AuditValues = Readonly<Record<string, string | number | boolean | null>>;

/** An audit record (ADR-003, "Users, Access and Billing"); `at` is set by the database. */
export type AuditEntry = {
  /** Null when no signed-in user acted: the operator CLI, or an invitee registering. */
  actorId: string | null;
  action: "invite.created" | "invite.used";
  targetType: "invite";
  targetId: string;
  before: AuditValues | null;
  after: AuditValues | null;
};

export type NewInvite = Invite & { tokenHash: string; createdById: string | null };

export type InviteLookup = {
  findByTokenHash: (tokenHash: string) => Promise<Invite | null>;
};

export type InviteStore = InviteLookup & {
  /** Stores the invite and its audit record in one transaction. */
  create: (invite: NewInvite, audit: AuditEntry) => Promise<void>;
};

/**
 * Used while an account is being created, bound to that account's transaction: the invite is
 * used up and audited if and only if the account is created.
 */
export type InviteRedemptionStore = InviteLookup & {
  /** Marks the invite used unless another request already did; false when it lost the race. */
  markUsed: (id: string, at: Date) => Promise<boolean>;
  appendAudit: (entry: AuditEntry) => Promise<void>;
};

/** The signed-in user as far as authorization is concerned. */
export type SessionUser = { id: string; role: Role };

export type GetSessionUser = (headers: Headers) => Promise<SessionUser | null>;

export type Clock = () => Date;

/** Random values: invite tokens and record IDs. A port so tests can fix them. */
export type Random = { token: () => string; id: () => string };

export type { Role };
