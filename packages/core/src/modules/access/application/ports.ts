import type { Invite } from "../domain/invite.ts";
import type { Role } from "../domain/permissions.ts";

// Interfaces this module's use cases need; infrastructure/ implements them.

/** Flat JSON: what changed, as before and after values. */
export type AuditValues = Readonly<Record<string, string | number | boolean | null>>;

/** An audit record (ADR-003, "Users, Access and Billing"); `at` is set by the database. */
export type AuditEntry = {
  /** Null when no signed-in user acted: the operator CLI, or an invitee registering. */
  actorId: string | null;
  action: "invite.created" | "invite.used" | "invite.resent";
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
  /**
   * Stores the invite and revokes its address's older unused invites, so only the newest link
   * works, marking them used at `now`; then writes the audit record `audit` builds from the
   * revoked invites' IDs. All in one transaction. Returns those IDs.
   */
  create: (
    invite: NewInvite,
    audit: (revokedIds: string[]) => AuditEntry,
    now: Date,
  ) => Promise<string[]>;
  findById: (id: string) => Promise<Invite | null>;
  /**
   * Gives an unused invite a new token hash, expiry and access-until date and writes the audit
   * record, in one transaction; false, writing nothing, when the invite was used meanwhile.
   */
  reissue: (
    id: string,
    next: { tokenHash: string; expiresAt: Date; accessUntil: Date | null },
    audit: AuditEntry,
  ) => Promise<boolean>;
};

/** One entry of the account directory: an account, or an unused invite whose address has none. */
export type AccountEntry = {
  kind: "user" | "invite";
  /** The account's ID, or the invite's. */
  id: string;
  email: string;
  role: Role;
  /** First moment without access; for an invite, the one the account will get. */
  accessUntil: Date | null;
  /** Email of the admin who sent the (used) invite; null when the operator CLI did. */
  invitedBy: string | null;
  /** When an invite's link stops working; null for an account. */
  expiresAt: Date | null;
  createdAt: Date;
};

/** Keyset position: entries strictly after this one, newest first. */
export type AccountCursor = { createdAt: Date; id: string };

export type AccountDirectory = {
  /** Entries ordered by createdAt, then id, both descending; at most `limit`. */
  list: (page: { cursor?: AccountCursor | undefined; limit: number }) => Promise<AccountEntry[]>;
};

/**
 * Used while an account is being created, bound to that account's transaction: the invite is
 * used up and audited if and only if the account is created.
 */
export type InviteRedemptionStore = InviteLookup & {
  /**
   * Marks the invite used unless another request already did, or a resend replaced the token
   * hash it was found by; false when it lost the race.
   */
  markUsed: (id: string, tokenHash: string, at: Date) => Promise<boolean>;
  appendAudit: (entry: AuditEntry) => Promise<void>;
};

/** The signed-in user as far as authorization is concerned. */
export type SessionUser = { id: string; role: Role };

export type GetSessionUser = (headers: Headers) => Promise<SessionUser | null>;

export type Clock = () => Date;

/** Random values: invite tokens and record IDs. A port so tests can fix them. */
export type Random = { token: () => string; id: () => string };

export type { Role };
