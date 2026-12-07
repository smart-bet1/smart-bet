import { hasPermission, type Role } from "./permissions.ts";

export type Invite = {
  id: string;
  /** Normalized with normalizeEmail. */
  email: string;
  role: Role;
  expiresAt: Date;
  usedAt: Date | null;
  /** The first moment the account will have no access; null for a role whose access never ends. */
  accessUntil: Date | null;
};

export type AccessUntilProblem = "required" | "inPast" | "notAllowed";

/** Refuses an invite whose access-until date the account could not use. */
export class AccessUntilInvalid extends Error {
  override name = "AccessUntilInvalid";
  readonly problem: AccessUntilProblem;
  constructor(problem: AccessUntilProblem) {
    super(
      {
        required: "An invite needs an access-until date",
        inPast: "The access-until date has already passed",
        notAllowed: "Access for this role never ends; it takes no access-until date",
      }[problem],
    );
    this.problem = problem;
  }
}

/**
 * An invite for a role whose access ends must say when, in the future; a role whose access never
 * ends takes no date. Keep in step with applyChange in entitlements/domain/entitlement.ts.
 */
export const accessUntilProblem = (
  role: Role,
  accessUntil: Date | null,
  now: Date,
): AccessUntilProblem | null => {
  if (hasPermission(role, "access.permanent")) return accessUntil === null ? null : "notAllowed";
  if (accessUntil === null) return "required";
  return accessUntil.getTime() > now.getTime() ? null : "inPast";
};

/** Email addresses compare case-insensitively, as Better Auth stores them in lower case. */
export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

export const inviteExpiresAt = (now: Date, ttlSeconds: number): Date =>
  new Date(now.getTime() + ttlSeconds * 1000);

/** An invite registers exactly the address it was sent to, once, before it expires. */
export const canRegisterWith = (invite: Invite, email: string, now: Date): boolean =>
  invite.usedAt === null &&
  now.getTime() < invite.expiresAt.getTime() &&
  invite.email === normalizeEmail(email);
