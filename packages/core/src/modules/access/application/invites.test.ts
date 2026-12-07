import { describe, expect, it } from "vitest";
import type { Invite } from "../domain/invite.ts";
import { checkInvite, issueInvite, redeemInvite, sendInvite } from "./invites.ts";
import type { AuditEntry, InviteRedemptionStore, InviteStore, NewInvite } from "./ports.ts";
import { hashToken } from "./tokens.ts";

const now = new Date("2026-12-07T12:00:00Z");
const accessUntil = new Date("2027-01-01T00:00:00Z");

const memoryStore = () => {
  const invites = new Map<string, NewInvite>();
  const audit: AuditEntry[] = [];
  const store: InviteStore & InviteRedemptionStore = {
    create: async (invite, entry) => {
      invites.set(invite.id, invite);
      audit.push(entry);
    },
    findByTokenHash: async (hash) =>
      [...invites.values()].find((invite) => invite.tokenHash === hash) ?? null,
    markUsed: async (id, at) => {
      const invite = invites.get(id);
      if (!invite || invite.usedAt) return false;
      invites.set(id, { ...invite, usedAt: at });
      return true;
    },
    appendAudit: async (entry) => void audit.push(entry),
  };
  return { store, invites, audit };
};

const random = { token: () => "fixed-token", id: () => "invite-1" };
const deps = <S extends InviteStore>(store: S) => ({
  store,
  now: () => now,
  ttlSeconds: 3600,
  random,
});

describe("issueInvite", () => {
  it("stores only the token hash, a normalized email and an audit record", async () => {
    const { store, invites, audit } = memoryStore();
    const { invite, token } = await issueInvite(deps(store), {
      email: " Ann@Example.com",
      role: "user",
      accessUntil,
      actorId: "admin-1",
    });

    const stored = invites.get(invite.id);
    expect(stored?.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(stored)).not.toContain(token);
    expect(stored).toMatchObject({
      email: "ann@example.com",
      expiresAt: new Date("2026-12-07T13:00:00Z"),
      createdById: "admin-1",
      accessUntil,
    });
    expect(audit).toEqual([
      expect.objectContaining({
        actorId: "admin-1",
        action: "invite.created",
        targetId: invite.id,
        after: {
          role: "user",
          expiresAt: "2026-12-07T13:00:00.000Z",
          accessUntil: "2027-01-01T00:00:00.000Z",
        },
      }),
    ]);
  });

  it.each([
    ["a user invite without a date", "user", null, /needs an access-until date/],
    ["a user invite with a past date", "user", now, /already passed/],
    ["an admin invite with a date", "admin", accessUntil, /never ends/],
  ] as const)("refuses %s and writes nothing", async (_name, role, date, message) => {
    const { store, invites, audit } = memoryStore();
    await expect(
      issueInvite(deps(store), {
        email: "ann@example.com",
        role,
        accessUntil: date,
        actorId: null,
      }),
    ).rejects.toThrow(message);
    expect(invites.size).toBe(0);
    expect(audit).toEqual([]);
  });
});

describe("sendInvite", () => {
  it("emails the link to the invited address", async () => {
    const { store, invites } = memoryStore();
    const sent: { to: string; text: string }[] = [];
    await sendInvite(
      {
        ...deps(store),
        webOrigin: "https://app.example.com",
        mailer: { send: async (mail) => void sent.push(mail) },
      },
      { email: "ann@example.com", role: "user", accessUntil, actorId: "admin-1" },
    );

    const token = sent[0]?.text.match(/invite\?token=([\w-]+)/)?.[1] ?? "";
    expect(sent[0]?.to).toBe("ann@example.com");
    expect([...invites.values()][0]?.tokenHash).toBe(hashToken(token));
  });
});

describe("redeemInvite", () => {
  const setup = async (overrides: Partial<Invite> = {}) => {
    const memory = memoryStore();
    const { invite, token } = await issueInvite(deps(memory.store), {
      email: "ann@example.com",
      role: "user",
      accessUntil,
      actorId: null,
    });
    const stored = memory.invites.get(invite.id);
    if (stored) memory.invites.set(invite.id, { ...stored, ...overrides });
    return { ...memory, token };
  };

  it("returns the invite's role and access-until date once, then refuses", async () => {
    const { store, token, audit } = await setup();
    const input = { token, email: "ann@example.com" };

    expect(await redeemInvite(deps(store), input)).toEqual({ role: "user", accessUntil });
    expect(await redeemInvite(deps(store), input)).toBeNull();
    expect(audit.map((entry) => entry.action)).toEqual(["invite.created", "invite.used"]);
    expect(audit[1]?.after).toEqual({
      usedAt: now.toISOString(),
      role: "user",
      accessUntil: accessUntil.toISOString(),
    });
  });

  it("refuses and writes no audit record when another request used the invite first", async () => {
    const { store, token, audit } = await setup();
    const lost = { ...store, markUsed: async () => false };

    expect(await redeemInvite(deps(lost), { token, email: "ann@example.com" })).toBeNull();
    expect(audit.map((entry) => entry.action)).toEqual(["invite.created"]);
  });

  it("refuses an unknown token, another address and an expired invite", async () => {
    const { store, token } = await setup();
    expect(await redeemInvite(deps(store), { token: "nope", email: "ann@example.com" })).toBeNull();
    expect(await redeemInvite(deps(store), { token, email: "bob@example.com" })).toBeNull();

    const expired = await setup({ expiresAt: now });
    expect(
      await redeemInvite(deps(expired.store), { token: expired.token, email: "ann@example.com" }),
    ).toBeNull();
  });
});

describe("checkInvite", () => {
  it("accepts a usable invite without using it up", async () => {
    const { store, invites } = memoryStore();
    const { invite, token } = await issueInvite(deps(store), {
      email: "ann@example.com",
      role: "user",
      accessUntil,
      actorId: null,
    });

    expect(await checkInvite(deps(store), { token, email: "ann@example.com" })).toBe(true);
    expect(await checkInvite(deps(store), { token, email: "bob@example.com" })).toBe(false);
    expect(invites.get(invite.id)?.usedAt).toBeNull();
  });
});
