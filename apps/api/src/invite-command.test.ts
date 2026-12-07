import { AccessUntilInvalid, InviteRefused } from "@smart-bet/core";
import { describe, expect, it, vi } from "vitest";
import { runInviteCommand } from "./invite-command.ts";

const invite = {
  id: "invite-1",
  expiresAt: new Date("2026-12-14T12:00:00Z"),
  accessUntil: new Date("2027-02-01T00:00:00Z"),
};
const input = (overrides: Partial<Parameters<typeof runInviteCommand>[0]> = {}) => ({
  email: "ann@example.com",
  accessUntil: "2027-01-31",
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

  it("refuses an access-until that is not a date and creates no invite", async () => {
    const args = input({ accessUntil: "31.01.2027" });
    expect(await runInviteCommand(args)).toEqual({
      ok: false,
      reason: expect.stringMatching(/YYYY-MM-DD/),
    });
    expect(args.inviteUser).not.toHaveBeenCalled();
  });

  it("reports a date the invite refuses", async () => {
    const args = input({
      inviteUser: vi.fn(async () => {
        throw new AccessUntilInvalid("inPast");
      }),
    });
    expect(await runInviteCommand(args)).toEqual({
      ok: false,
      reason: expect.stringMatching(/already passed/),
    });
  });

  it("reports an address that already has an account", async () => {
    const args = input({
      inviteUser: vi.fn(async () => {
        throw new InviteRefused("accountExists");
      }),
    });
    expect(await runInviteCommand(args)).toEqual({
      ok: false,
      reason: "This email address already has an account",
    });
  });

  it("invites the address until the end of the given UTC day", async () => {
    const args = input();
    expect(await runInviteCommand(args)).toEqual({
      ok: true,
      inviteId: invite.id,
      expiresAt: invite.expiresAt,
      accessUntil: invite.accessUntil,
    });
    expect(args.inviteUser).toHaveBeenCalledWith({
      email: "ann@example.com",
      accessUntil: new Date("2027-02-01T00:00:00Z"),
    });
  });
});
