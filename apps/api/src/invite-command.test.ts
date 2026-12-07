import { describe, expect, it, vi } from "vitest";
import { runInviteCommand } from "./invite-command.ts";

const invite = { id: "invite-1", expiresAt: new Date("2026-12-14T12:00:00Z") };
const input = (overrides: Partial<Parameters<typeof runInviteCommand>[0]> = {}) => ({
  email: "ann@example.com",
  mailTransport: "log" as const,
  accountsOn: true,
  inviteUser: vi.fn(async () => invite),
  ...overrides,
});

describe("runInviteCommand", () => {
  it("refuses without a mail transport and creates no invite", async () => {
    const args = input({ mailTransport: "none" });
    expect(await runInviteCommand(args)).toEqual({
      ok: false,
      reason: expect.stringMatching(/MAIL_TRANSPORT/),
    });
    expect(args.inviteUser).not.toHaveBeenCalled();
  });

  it("refuses while accounts are off and creates no invite", async () => {
    const args = input({ accountsOn: false });
    expect(await runInviteCommand(args)).toEqual({
      ok: false,
      reason: expect.stringMatching(/FLAG_ACCOUNTS/),
    });
    expect(args.inviteUser).not.toHaveBeenCalled();
  });

  it("invites the address when mail can be sent and accounts are on", async () => {
    const args = input();
    expect(await runInviteCommand(args)).toEqual({
      ok: true,
      inviteId: invite.id,
      expiresAt: invite.expiresAt,
    });
    expect(args.inviteUser).toHaveBeenCalledWith({ email: "ann@example.com" });
  });
});
