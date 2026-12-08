// The invite command's decision, apart from its wiring so it can be tested without a database.
import { accessUntilDateSchema } from "@smart-bet/contracts";
import { AccessUntilInvalid, InviteRefused } from "@smart-bet/core";

export type InviteCommandInput = {
  email: string;
  /** YYYY-MM-DD: access lasts through the end of that day in UTC. */
  accessUntil: string;
  mailTransport: "log" | "smtp" | "none";
  accountsOn: boolean;
  inviteUser: (input: {
    email: string;
    accessUntil: Date;
  }) => Promise<{ id: string; expiresAt: Date; accessUntil: Date | null }>;
};

export type InviteCommandResult =
  | { ok: true; inviteId: string; expiresAt: Date; accessUntil: Date | null }
  | { ok: false; reason: string };

/** Refuses, before anything is written, an invite nobody could receive or use. */
export async function runInviteCommand(input: InviteCommandInput): Promise<InviteCommandResult> {
  const accessUntil = accessUntilDateSchema.safeParse(input.accessUntil);
  if (!accessUntil.success)
    return { ok: false, reason: "--access-until must be a date as YYYY-MM-DD" };
  if (input.mailTransport === "none")
    return {
      ok: false,
      reason: "No mail transport is configured (MAIL_TRANSPORT): the invite could not be sent",
    };
  if (!input.accountsOn)
    return {
      ok: false,
      reason: "Accounts are off (FLAG_ACCOUNTS): the invite link would lead to a missing page",
    };
  try {
    const invite = await input.inviteUser({ email: input.email, accessUntil: accessUntil.data });
    return {
      ok: true,
      inviteId: invite.id,
      expiresAt: invite.expiresAt,
      accessUntil: invite.accessUntil,
    };
  } catch (error) {
    if (error instanceof AccessUntilInvalid || error instanceof InviteRefused)
      return { ok: false, reason: error.message };
    throw error;
  }
}
