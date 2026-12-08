import type { AuditAction } from "@smart-bet/contracts";
import type { Role } from "../../access/index.ts";

// Interfaces this module's use cases need; infrastructure/ implements them.

/** A user as far as access dates are concerned. */
export type AccessHolder = { id: string; role: Role; accessUntil: Date | null };

/** Flat JSON: what changed, as before and after values. */
type AuditValues = Readonly<Record<string, string | null>>;

/** An audit record of an access change (ADR-003, "Users, Access and Billing"). */
export type AccessAuditEntry = {
  /** Null when the operator CLI acted, not a signed-in user. */
  actorId: string | null;
  // Taken from the contract's list, so the admin area knows every action written.
  action: Extract<AuditAction, `access.${string}`>;
  targetType: "user";
  targetId: string;
  before: AuditValues;
  after: AuditValues;
};

export type EntitlementStore = {
  /** The user's access-until date; null when none is set or the user does not exist. */
  accessUntilOf: (userId: string) => Promise<Date | null>;
  /** By an email address normalized with normalizeEmail. */
  findByEmail: (email: string) => Promise<AccessHolder | null>;
  findById: (id: string) => Promise<AccessHolder | null>;
  /**
   * Sets the date and writes the audit record in one transaction, unless the date is no longer
   * `before` (another change won the race): then it writes nothing and returns false.
   */
  changeAccessUntil: (
    userId: string,
    before: Date | null,
    after: Date,
    audit: AccessAuditEntry,
  ) => Promise<boolean>;
};

export type Clock = () => Date;
