import { describe, expect, it } from "vitest";
import { Refusal } from "../../../platform/errors/index.ts";
import type { Invite } from "../domain/invite.ts";
import {
  AccessUntilInvalid,
  checkInvite,
  InviteRefused,
  issueInvite,
  redeemInvite,
  resendInvite,
  sendInvite,
} from "./invites.ts";
import type { AuditEntry, InviteRedemptionStore, InviteStore, NewInvite } from "./ports.ts";
import { hashToken } from "./tokens.ts";

const now = new Date("2026-12-07T12:00:00Z");
const accessUntil = new Date("2027-01-01T00:00:00Z");

const memoryStore = () => {
  const invites = new Map<string, NewInvite>();
  const audit: AuditEntry[] = [];
  const store: InviteStore & InviteRedemptionStore = {
    create: async (invite, entries, at) => {
      const revoked = [...invites.values()].filter(
        (older) => older.email === invite.email && !older.usedAt,
      );
      for (const older of revoked) invites.set(older.id, { ...older, usedAt: at });
      invites.set(invite.id, invite);
      audit.push(...entries(revoked.map(({ id }) => id)));
    },
    // Map order is insertion order, so the last unused one is the newest.
    newestUnusedId: async (email) =>
      [...invites.values()].findLast((invite) => invite.email === email && !invite.usedAt)?.id ??
      null,
    findByTokenHash: async (hash) =>
      [...invites.values()].find((invite) => invite.tokenHash === hash) ?? null,
    markUsed: async (id, tokenHash, at) => {
      const invite = invites.get(id);
      if (!invite || invite.usedAt || invite.tokenHash !== tokenHash) return false;
      invites.set(id, { ...invite, usedAt: at });
      return true;
    },
    appendAudit: async (entry) => void audit.push(entry),
    findById: async (id) => invites.get(id) ?? null,
    reissue: async (id, next, entry) => {
      const invite = invites.get(id);
      if (!invite || invite.usedAt) return false;
      invites.set(id, { ...invite, ...next });
      audit.push(entry);
      return true;
    },
  };
  return { store, invites, audit };
};

const random = { token: () => "fixed-token", id: () => "invite-1" };
const deps = <S extends InviteStore>(store: S) => ({
  store,
  now: () => now,
  ttlSeconds: 3600,
  random,
  accountExists: async () => false,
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
          revokedInviteIds: null,
        },
      }),
    ]);
  });

  it("revokes the address's older unused invites and names them in the audit record", async () => {
    const { store, invites, audit } = memoryStore();
    let id = 0;
    const counting = { ...deps(store), random: { token: () => `t${++id}`, id: () => `i${id}` } };
    const input = { email: "ann@example.com", role: "user", accessUntil, actorId: null } as const;
    await issueInvite(counting, input);
    await issueInvite(counting, input);
    await issueInvite(counting, input);

    expect([...invites.values()].map((invite) => [invite.id, invite.usedAt])).toEqual([
      ["i1", now],
      ["i2", now],
      ["i3", null],
    ]);
    expect(audit.map(({ action, targetId }) => `${action} ${targetId}`)).toEqual([
      "invite.created i1",
      "invite.revoked i1",
      "invite.created i2",
      "invite.revoked i2",
      "invite.created i3",
    ]);
    expect(
      audit
        .filter((entry) => entry.action === "invite.created")
        .map((entry) => entry.after?.revokedInviteIds),
    ).toEqual([null, "i1", "i2"]);
    expect(audit[1]).toEqual({
      actorId: null,
      action: "invite.revoked",
      targetType: "invite",
      targetId: "i1",
      before: { usedAt: null },
      after: { usedAt: now.toISOString(), replacedBy: "i2" },
    });
    const check = { store, now: () => now };
    expect(await checkInvite(check, { token: "t1", email: input.email })).toBe(false);
    expect(await checkInvite(check, { token: "t3", email: input.email })).toBe(true);
  });

  it("refuses an address that has an account, writing nothing", async () => {
    const { store, invites, audit } = memoryStore();
    const attempt = issueInvite(
      { ...deps(store), accountExists: async (email) => email === "ann@example.com" },
      { email: " Ann@Example.com", role: "user", accessUntil, actorId: null },
    );
    await expect(attempt).rejects.toEqual(new InviteRefused("accountExists"));
    await expect(attempt).rejects.toBeInstanceOf(Refusal);
    expect([invites.size, audit.length]).toEqual([0, 0]);
  });

  it.each([
    [
      "a user invite without a date",
      "user",
      null,
      "required",
      "An invite needs an access-until date",
    ],
    [
      "a user invite with a past date",
      "user",
      now,
      "inPast",
      "The access-until date has already passed",
    ],
    [
      "an admin invite with a date",
      "admin",
      accessUntil,
      "notAllowed",
      "Access for this role never ends; it takes no access-until date",
    ],
  ] as const)("refuses %s and writes nothing", async (_name, role, date, problem, message) => {
    const { store, invites, audit } = memoryStore();
    const attempt = issueInvite(deps(store), {
      email: "ann@example.com",
      role,
      accessUntil: date,
      actorId: null,
    });
    await expect(attempt).rejects.toBeInstanceOf(AccessUntilInvalid);
    await expect(attempt).rejects.toBeInstanceOf(Refusal);
    await expect(attempt).rejects.toMatchObject({ name: "AccessUntilInvalid", problem, message });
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

  it("refuses a link that a resend replaced after it was looked up", async () => {
    const { store, token, audit } = await setup();
    // The resend lands between the redemption's lookup and its update.
    const racing = {
      ...store,
      findByTokenHash: async (hash: string) => {
        const found = await store.findByTokenHash(hash);
        if (found)
          await store.reissue(
            found.id,
            { tokenHash: hashToken("resent"), expiresAt: found.expiresAt, accessUntil },
            { ...audit[0], action: "invite.resent" } as AuditEntry,
          );
        return found;
      },
    };

    expect(await redeemInvite(deps(racing), { token, email: "ann@example.com" })).toBeNull();
    expect(audit.map((entry) => entry.action)).toEqual(["invite.created", "invite.resent"]);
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

describe("resendInvite", () => {
  const later = new Date("2026-12-09T12:00:00Z");
  const newAccessUntil = new Date("2027-02-01T00:00:00Z");

  // The invite's link (one hour) has expired by `later`: an expired invite may be sent again.
  const sent = async () => {
    const memory = memoryStore();
    const mails: { to: string; text: string }[] = [];
    const base = {
      ...deps(memory.store),
      mailer: { send: async (mail: { to: string; text: string }) => void mails.push(mail) },
      webOrigin: "https://web.test",
    };
    await issueInvite(base, { email: "ann@example.com", role: "user", accessUntil, actorId: null });
    let tokens = 0;
    const resendDeps = {
      ...base,
      now: () => later,
      random: { token: () => `new-token-${++tokens}`, id: () => "unused" },
      accountExists: async () => false,
    };
    return { ...memory, mails, resendDeps };
  };

  const input = {
    inviteId: "invite-1",
    accessUntil: newAccessUntil,
    role: "user",
    actorId: "admin-1",
  } as const;

  it("mails a new token, expiry and access date, audits them, and the old token stops working", async () => {
    const { store, invites, audit, mails, resendDeps } = await sent();
    const invite = await resendInvite(resendDeps, input);

    expect(invite).toMatchObject({
      expiresAt: new Date("2026-12-09T13:00:00Z"),
      accessUntil: newAccessUntil,
    });
    expect(invites.get("invite-1")).toMatchObject({
      tokenHash: hashToken("new-token-1"),
      accessUntil: newAccessUntil,
    });
    expect(mails.at(-1)?.text).toContain("token=new-token-1");
    expect(audit.at(-1)).toEqual({
      actorId: "admin-1",
      action: "invite.resent",
      targetType: "invite",
      targetId: "invite-1",
      before: { expiresAt: "2026-12-07T13:00:00.000Z", accessUntil: "2027-01-01T00:00:00.000Z" },
      after: { expiresAt: "2026-12-09T13:00:00.000Z", accessUntil: "2027-02-01T00:00:00.000Z" },
    });
    const check = { store, now: () => new Date("2026-12-09T12:30:00Z") };
    const email = "ann@example.com";
    expect(await checkInvite(check, { token: "fixed-token", email })).toBe(false);
    expect(await checkInvite(check, { token: "new-token-1", email })).toBe(true);
  });

  it.each([
    ["an unknown invite", { inviteId: "nope" }, {}, "notFound"],
    ["an invite of another role", { role: "admin" }, {}, "otherRole"],
    ["an address that has an account", {}, { accountExists: async () => true }, "accountExists"],
  ] as const)("refuses %s, writing and mailing nothing", async (_name, change, extra, problem) => {
    const { audit, mails, resendDeps } = await sent();
    const before = [audit.length, mails.length];
    const attempt = resendInvite({ ...resendDeps, ...extra }, { ...input, ...change });
    await expect(attempt).rejects.toEqual(new InviteRefused(problem));
    await expect(attempt).rejects.toMatchObject({ problem });
    expect([audit.length, mails.length]).toEqual(before);
  });

  it("refuses a last day that has passed, writing and mailing nothing", async () => {
    const { audit, mails, resendDeps } = await sent();
    const before = [audit.length, mails.length];
    await expect(resendInvite(resendDeps, { ...input, accessUntil: later })).rejects.toEqual(
      new AccessUntilInvalid("inPast"),
    );
    expect([audit.length, mails.length]).toEqual(before);
  });

  it("refuses an invite that a newer unused one replaced, with its own message", async () => {
    const { resendDeps } = await sent();
    const replaced = {
      ...resendDeps,
      store: { ...resendDeps.store, newestUnusedId: async () => "newer" },
    };
    const attempt = resendInvite(replaced, input);
    await expect(attempt).rejects.toMatchObject({
      problem: "replaced",
      message: "This invite was replaced by a newer one",
    });
  });

  it("refuses a used invite", async () => {
    const { store, invites, resendDeps } = await sent();
    await store.markUsed("invite-1", invites.get("invite-1")?.tokenHash ?? "", now);
    await expect(resendInvite(resendDeps, input)).rejects.toMatchObject({ problem: "used" });
  });
});
