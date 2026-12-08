import type { AuditAction, AuditValues as AuditValuesSchema } from "@smart-bet/contracts";
import type { Invite } from "../domain/invite.ts";
import type { Role } from "../domain/permissions.ts";

// Interfaces this module's use cases need; infrastructure/ implements them.

/** Flat JSON: what changed, as before and after values; the shape the admin area reads. */
export type AuditValues = Readonly<AuditValuesSchema>;

/** An audit record (ADR-003, "Users, Access and Billing"); `at` is set by the database. */
export type AuditEntry = {
  /** Null when no signed-in user acted: the operator CLI, or an invitee registering. */
  actorId: string | null;
  targetId: string;
  before: AuditValues | null;
  after: AuditValues | null;
} & (
  | {
      // Taken from the contract's list, so the admin area knows every action written.
      action: Extract<AuditAction, `invite.${string}`>;
      targetType: "invite";
    }
  | { action: Extract<AuditAction, `user.${string}`>; targetType: "user" }
);

export type NewInvite = Invite & { tokenHash: string; createdById: string | null };

export type InviteLookup = {
  findByTokenHash: (tokenHash: string) => Promise<Invite | null>;
};

export type InviteStore = InviteLookup & {
  /**
   * Revokes the address's older unused invites, marking them used at `now`, so only the newest
   * link works; stores the invite; then writes the audit records `audit` builds from the IDs the
   * revocation changed. All in one transaction, which no other invite to the address overlaps.
   */
  create: (
    invite: NewInvite,
    audit: (revokedIds: string[]) => AuditEntry[],
    now: Date,
  ) => Promise<void>;
  /** The address's newest unused invite, by creation time and then ID; null when none. */
  newestUnusedId: (email: string) => Promise<string | null>;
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

type AccountFields = {
  /** The account's ID, or the invite's. */
  id: string;
  email: string;
  role: Role;
  /** First moment without access; for an invite, the one the account will get. */
  accessUntil: Date | null;
  /** Email of the admin who sent the (used) invite; null when the operator CLI did. */
  invitedBy: string | null;
  createdAt: Date;
  /** Since when the account is blocked; null when it is not, and for an invite. */
  blockedAt: Date | null;
  /** The account's last successful sign-in; null before the first, and for an invite. */
  lastSignInAt: Date | null;
};

/** One entry of the account directory: an account, or an unused invite whose address has none. */
export type AccountEntry =
  | (AccountFields & { kind: "user"; expiresAt: null })
  | (AccountFields & {
      kind: "invite";
      /** When the invite's link stops working. */
      expiresAt: Date;
    });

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

/** An account as far as blocking is concerned. */
export type BlockTarget = { id: string; role: Role; blockedAt: Date | null };

export type BlockStore = {
  findById: (id: string) => Promise<BlockTarget | null>;
  /**
   * Blocks the account (`blockedAt` a date) and ends all its sessions, or unblocks it (null), and
   * writes the audit record, in one transaction. False, writing nothing, when the account is
   * already in that state (another admin was faster).
   */
  setBlocked: (id: string, blockedAt: Date | null, audit: AuditEntry) => Promise<boolean>;
};

export type SignInGate = {
  /**
   * Whether the account is blocked; false for an unknown account. With `waitForBlock` it reads
   * under a share lock, so a block being written is waited for and its result seen. Only for
   * reads outside any transaction: one Better Auth holds on another connection could deadlock.
   */
  isBlocked: (userId: string, options: { waitForBlock: boolean }) => Promise<boolean>;
};

/** One audit record as the admin area reads it, with the current email of each ID it names. */
export type AuditListing = {
  id: string;
  at: Date;
  actorId: string | null;
  /** The acting account's email; null without an actor, or when the account is gone. */
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string;
  /** The target account's or invite's email; null when it is gone or of another type. */
  targetEmail: string | null;
  before: AuditValues | null;
  after: AuditValues | null;
};

/** Keyset position: records strictly after this one, newest first. */
export type AuditCursor = { at: Date; id: string };

/** An account's email, normalized with normalizeEmail, or an exact ID: either one matches. */
export type AuditParty = { id: string; email: string };

/** Filters of the audit log; every one given must match. */
export type AuditFilter = {
  action?: string | undefined;
  actor?: AuditParty | undefined;
  /** A target email also matches the invites sent to that address. */
  target?: AuditParty | undefined;
  /** Inclusive. */
  from?: Date | undefined;
  /** Exclusive. */
  until?: Date | undefined;
};

export type AuditLog = {
  /** Records ordered by `at`, then id, both descending; at most `limit`. Never writes. */
  list: (query: {
    filter: AuditFilter;
    cursor?: AuditCursor | undefined;
    limit: number;
  }) => Promise<AuditListing[]>;
};

/** The signed-in user as far as authorization is concerned. */
export type SessionUser = { id: string; role: Role };

export type GetSessionUser = (headers: Headers) => Promise<SessionUser | null>;

export type Clock = () => Date;

/** Random values: invite tokens and record IDs. A port so tests can fix them. */
export type Random = { token: () => string; id: () => string };

export type { Role };
