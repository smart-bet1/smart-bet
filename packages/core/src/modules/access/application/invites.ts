import { randomUUID } from "node:crypto";
import type { Mailer } from "../../../platform/mail/index.ts";
import { canRegisterWith, inviteExpiresAt, normalizeEmail } from "../domain/invite.ts";
import type { Role } from "../domain/permissions.ts";
import { inviteMail } from "./mails.ts";
import type { Clock, InviteStore } from "./ports.ts";
import { generateToken, hashToken } from "./tokens.ts";

export type InviteDeps = {
  store: InviteStore;
  now: Clock;
  ttlSeconds: number;
};

export type IssueInviteInput = { email: string; role: Role; actorId: string | null };

/** Creates an invite and returns its token. The token exists only in this return value. */
export async function issueInvite(deps: InviteDeps, input: IssueInviteInput) {
  const now = deps.now();
  const token = generateToken();
  const invite = {
    id: randomUUID(),
    email: normalizeEmail(input.email),
    role: input.role,
    expiresAt: inviteExpiresAt(now, deps.ttlSeconds),
    usedAt: null,
  };
  await deps.store.create(
    { ...invite, tokenHash: hashToken(token), createdById: input.actorId },
    {
      actorId: input.actorId,
      action: "invite.created",
      targetType: "invite",
      targetId: invite.id,
      before: null,
      after: { role: invite.role, expiresAt: invite.expiresAt.toISOString() },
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

/**
 * Called while an account is being created: uses up the invite and returns the role it grants,
 * or null when the token is unknown, used, expired or meant for another address.
 */
export async function redeemInvite(
  deps: Pick<InviteDeps, "store" | "now">,
  input: { token: string; email: string },
): Promise<Role | null> {
  const now = deps.now();
  const invite = await deps.store.findByTokenHash(hashToken(input.token));
  if (!invite || !canRegisterWith(invite, input.email, now)) return null;
  const used = await deps.store.markUsed(invite.id, now, {
    actorId: null,
    action: "invite.used",
    targetType: "invite",
    targetId: invite.id,
    before: { usedAt: null },
    after: { usedAt: now.toISOString(), role: invite.role },
  });
  return used ? invite.role : null;
}
