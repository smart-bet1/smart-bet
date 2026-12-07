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
    (revokedIds) => ({
      actorId: input.actorId,
      action: "invite.created",
      targetType: "invite",
      targetId: invite.id,
      before: null,
      after: {
        role: invite.role,
        expiresAt: invite.expiresAt.toISOString(),
        accessUntil: invite.accessUntil?.toISOString() ?? null,
        // The address's older unused invites, which stop working now; null when there were none.
        revokedInviteIds: revokedIds.length > 0 ? revokedIds.join(",") : null,
      },
    }),
    now,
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

export type InviteResendProblem = "notFound" | "used" | "otherRole" | "accountExists";

/** Refuses to resend an invite that could not register anyone, or not through this route. */
export class InviteResendRefused extends Error {
  override name = "InviteResendRefused";
  readonly problem: InviteResendProblem;
  constructor(problem: InviteResendProblem) {
    super(
      {
        notFound: "No invite has this ID",
        used: "This invite has already been used",
        otherRole: "This invite is for a role that cannot be invited here",
        accountExists: "This email address already has an account",
      }[problem],
    );
    this.problem = problem;
  }
}

export type ResendInviteDeps = SendInviteDeps & {
  accountExists: (email: string) => Promise<boolean>;
};

/**
 * Admin use case: emails an unused invite (expired or not) again with a new token and expiry, so
 * the old link stops working, and the given access-until date. Throws AccessUntilInvalid or
 * InviteResendRefused, writing nothing, when the date does not fit the role, or the invite is
 * unknown, used, of another role than `role`, or its address already has an account. The change
 * commits before the mail is sent, as for a new invite (ADR-005, "Mail").
 */
export async function resendInvite(
  deps: ResendInviteDeps,
  input: { inviteId: string; accessUntil: Date | null; role: Role; actorId: string | null },
) {
  const now = deps.now();
  const invite = await deps.store.findById(input.inviteId);
  if (!invite) throw new InviteResendRefused("notFound");
  if (invite.usedAt) throw new InviteResendRefused("used");
  if (invite.role !== input.role) throw new InviteResendRefused("otherRole");
  const problem = accessUntilProblem(invite.role, input.accessUntil, now);
  if (problem) throw new AccessUntilInvalid(problem);
  if (await deps.accountExists(invite.email)) throw new InviteResendRefused("accountExists");
  const token = (deps.random ?? systemRandom).token();
  const expiresAt = inviteExpiresAt(now, deps.ttlSeconds);
  const reissued = await deps.store.reissue(
    invite.id,
    { tokenHash: hashToken(token), expiresAt, accessUntil: input.accessUntil },
    {
      actorId: input.actorId,
      action: "invite.resent",
      targetType: "invite",
      targetId: invite.id,
      before: {
        expiresAt: invite.expiresAt.toISOString(),
        accessUntil: invite.accessUntil?.toISOString() ?? null,
      },
      after: {
        expiresAt: expiresAt.toISOString(),
        accessUntil: input.accessUntil?.toISOString() ?? null,
      },
    },
  );
  if (!reissued) throw new InviteResendRefused("used");
  await deps.mailer.send(inviteMail(invite.email, inviteLink(deps.webOrigin, token), expiresAt));
  return { ...invite, expiresAt, accessUntil: input.accessUntil };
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
  const tokenHash = hashToken(input.token);
  const invite = await deps.store.findByTokenHash(tokenHash);
  if (!invite || !canRegisterWith(invite, input.email, now)) return null;
  if (!(await deps.store.markUsed(invite.id, tokenHash, now))) return null;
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
