import type { Role } from "./permissions.ts";

export type Invite = {
  id: string;
  /** Normalized with normalizeEmail. */
  email: string;
  role: Role;
  expiresAt: Date;
  usedAt: Date | null;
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
