// The invite command's decision, apart from its wiring so it can be tested without a database.

export type InviteCommandInput = {
  email: string;
  mailTransport: "log" | "none";
  accountsOn: boolean;
  inviteUser: (input: { email: string }) => Promise<{ id: string; expiresAt: Date }>;
};

export type InviteCommandResult =
  | { ok: true; inviteId: string; expiresAt: Date }
  | { ok: false; reason: string };

/** Refuses, before anything is written, an invite nobody could receive or use. */
export async function runInviteCommand(input: InviteCommandInput): Promise<InviteCommandResult> {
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
  const invite = await input.inviteUser({ email: input.email });
  return { ok: true, inviteId: invite.id, expiresAt: invite.expiresAt };
}
