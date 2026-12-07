import type { Mailer } from "../../../platform/mail/index.ts";
import {
  AccessUntilInvalid,
  accessUntilProblem,
  canRegisterWith,
  inviteExpiresAt,
  normalizeEmail,
} from "../domain/invite.ts";
import type { Role } from "../domain/permissions.ts";
import { inviteMail } from "./mails.ts";
import type { Clock, InviteLookup, InviteRedemptionStore, InviteStore, Random } from "./ports.ts";
import { hashToken, systemRandom } from "./tokens.ts";

export type InviteDeps = {
  store: InviteStore;
  now: Clock;
  ttlSeconds: number;
  random?: Random;
};

export type IssueInviteInput = {
  email: string;
  role: Role;
  /** When the account's access will end; null for a role whose access never ends. */
  accessUntil: Date | null;
  actorId: string | null;
};

/**
 * Creates an invite and returns its token. The token exists only in this return value. Throws
 * AccessUntilInvalid, before writing anything, when the access-until date does not fit the role.
 */
export async function issueInvite(deps: InviteDeps, input: IssueInviteInput) {
  const now = deps.now();
  const problem = accessUntilProblem(input.role, input.accessUntil, now);
  if (problem) throw new AccessUntilInvalid(problem);
  const random = deps.random ?? systemRandom;
  const token = random.token();
  const invite = {
    id: random.id(),
    email: normalizeEmail(input.email),
    role: input.role,
    expiresAt: inviteExpiresAt(now, deps.ttlSeconds),
    usedAt: null,
    accessUntil: input.accessUntil,
  };
  await deps.store.create(
    { ...invite, tokenHash: hashToken(token), createdById: input.actorId },
    {
      actorId: input.actorId,
      action: "invite.created",
      targetType: "invite",
      targetId: invite.id,
      before: null,
      after: {
        role: invite.role,
        expiresAt: invite.expiresAt.toISOString(),
        accessUntil: invite.accessUntil?.toISOString() ?? null,
      },
    },
  );
  return { invite, token };
}

export type SendInviteDeps = InviteDeps & { mailer: Mailer; webOrigin: string };

/** Admin use case: invite an address and email it the link. */
export async function sendInvite(deps: SendInviteDeps, input: IssueInviteInput) {
  const { invite, token } = await issueInvite(deps, input);
  await deps.mailer.send(
    inviteMail(invite.email, inviteLink(deps.webOrigin, token), invite.expiresAt),
  );
  return invite;
}

export const inviteLink = (webOrigin: string, token: string): string =>
  `${webOrigin}/invite?token=${encodeURIComponent(token)}`;

type InviteInput = { token: string; email: string };

/** Whether the token is a usable invite for this address; uses nothing up. */
export async function checkInvite(
  deps: { store: InviteLookup; now: Clock },
  input: InviteInput,
): Promise<boolean> {
  const invite = await deps.store.findByTokenHash(hashToken(input.token));
  return invite !== null && canRegisterWith(invite, input.email, deps.now());
}

/** What a used invite gives the new account. */
export type InviteGrant = { role: Role; accessUntil: Date | null };

/**
 * Called while an account is being created, inside its transaction: uses up the invite, writes
 * the audit record and returns the role and access-until date it grants, or null when the token
 * is unknown, used, expired or meant for another address.
 */
export async function redeemInvite(
  deps: { store: InviteRedemptionStore; now: Clock },
  input: InviteInput,
): Promise<InviteGrant | null> {
  const now = deps.now();
  const invite = await deps.store.findByTokenHash(hashToken(input.token));
  if (!invite || !canRegisterWith(invite, input.email, now)) return null;
  if (!(await deps.store.markUsed(invite.id, now))) return null;
  await deps.store.appendAudit({
    actorId: null,
    action: "invite.used",
    targetType: "invite",
    targetId: invite.id,
    before: { usedAt: null },
    after: {
      usedAt: now.toISOString(),
      role: invite.role,
      accessUntil: invite.accessUntil?.toISOString() ?? null,
    },
  });
  return { role: invite.role, accessUntil: invite.accessUntil };
}
