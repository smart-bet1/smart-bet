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

export type InviteStore = {
  /** Stores the invite and its audit record in one transaction. */
  create: (invite: NewInvite, audit: AuditEntry) => Promise<void>;
  findByTokenHash: (tokenHash: string) => Promise<Invite | null>;
  /**
   * Marks the invite used and writes the audit record in one transaction, only if nobody used it
   * first. Returns false when another request won the race.
   */
  markUsed: (id: string, at: Date, audit: AuditEntry) => Promise<boolean>;
};

/** The signed-in user as far as authorization is concerned. */
export type SessionUser = { id: string; role: Role };

export type GetSessionUser = (headers: Headers) => Promise<SessionUser | null>;

export type Clock = () => Date;

export type { Role };
