import { Refusal } from "../../../platform/errors/index.ts";
import type { Mailer } from "../../../platform/mail/index.ts";
import {
  type AccessUntilProblem,
  accessUntilProblem,
  canRegisterWith,
  inviteExpiresAt,
  normalizeEmail,
} from "../domain/invite.ts";
import type { Role } from "../domain/permissions.ts";
import { inviteMail } from "./mails.ts";
import type {
  AuditEntry,
  Clock,
  InviteLookup,
  InviteRedemptionStore,
  InviteStore,
  Random,
} from "./ports.ts";
import { hashToken, systemRandom } from "./tokens.ts";

/** Refuses an invite whose access-until date the account could not use. */
export class AccessUntilInvalid extends Refusal<AccessUntilProblem> {
  override name = "AccessUntilInvalid";
  constructor(problem: AccessUntilProblem) {
    super(
      problem,
      {
        required: "An invite needs an access-until date",
        inPast: "The access-until date has already passed",
        notAllowed: "Access for this role never ends; it takes no access-until date",
      }[problem],
    );
  }
}

export type InviteDeps = {
  store: InviteStore;
  now: Clock;
  ttlSeconds: number;
  random?: Random;
  /** Whether an account has this address (normalized with normalizeEmail). */
  accountExists: (email: string) => Promise<boolean>;
};

export type IssueInviteInput = {
  email: string;
  role: Role;
  /** When the account's access will end; null for a role whose access never ends. */
  accessUntil: Date | null;
  actorId: string | null;
};

/**
 * Creates an invite and returns its token. The token exists only in this return value. The
 * address's older unused invites are revoked in the same transaction, so only the newest link
 * works. Throws, before writing anything, AccessUntilInvalid when the access-until date does not
 * fit the role, and InviteRefused when the address already has an account.
 */
export async function issueInvite(deps: InviteDeps, input: IssueInviteInput) {
  const now = deps.now();
  const problem = accessUntilProblem(input.role, input.accessUntil, now);
  if (problem) throw new AccessUntilInvalid(problem);
  if (await deps.accountExists(normalizeEmail(input.email)))
    throw new InviteRefused("accountExists");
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
    (revokedIds) => [
      ...revokedIds.map(
        (id): AuditEntry => ({
          actorId: input.actorId,
          action: "invite.revoked",
          targetType: "invite",
          targetId: id,
          before: { usedAt: null },
          after: { usedAt: now.toISOString(), replacedBy: invite.id },
        }),
      ),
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
          // The address's older unused invites, which stop working now; null when none.
          revokedInviteIds: revokedIds.length > 0 ? revokedIds.join(",") : null,
        },
      },
    ],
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

export type InviteProblem = "notFound" | "used" | "replaced" | "otherRole" | "accountExists";

/** Refuses an invite that could not register anyone, or not through this route. */
export class InviteRefused extends Refusal<InviteProblem> {
  override name = "InviteRefused";
  constructor(problem: InviteProblem) {
    super(
      problem,
      {
        notFound: "No invite has this ID",
        // A revoked invite is marked used too, and nothing stored tells the two apart.
        used: "This invite has been used or replaced by a newer one",
        replaced: "This invite was replaced by a newer one",
        otherRole: "This invite is for a role that cannot be invited here",
        accountExists: "This email address already has an account",
      }[problem],
    );
  }
}

/**
 * Admin use case: emails an unused invite (expired or not) again with a new token and expiry, so
 * the old link stops working, and the given access-until date. Throws AccessUntilInvalid or
 * InviteRefused, writing nothing, when the date does not fit the role, or the invite is
 * unknown, used or revoked, replaced by a newer unused one, of another role than `role`, or its
 * address already has an account. The change
 * commits before the mail is sent, as for a new invite (ADR-005, "Mail").
 */
export async function resendInvite(
  deps: SendInviteDeps,
  input: { inviteId: string; accessUntil: Date | null; role: Role; actorId: string | null },
) {
  const now = deps.now();
  const invite = await deps.store.findById(input.inviteId);
  if (!invite) throw new InviteRefused("notFound");
  if (invite.usedAt) throw new InviteRefused("used");
  // Only invites left from before older ones were revoked can have a newer unused sibling.
  if ((await deps.store.newestUnusedId(invite.email)) !== invite.id)
    throw new InviteRefused("replaced");
  if (invite.role !== input.role) throw new InviteRefused("otherRole");
  const problem = accessUntilProblem(invite.role, input.accessUntil, now);
  if (problem) throw new AccessUntilInvalid(problem);
  if (await deps.accountExists(invite.email)) throw new InviteRefused("accountExists");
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
  if (!reissued) throw new InviteRefused("used");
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
