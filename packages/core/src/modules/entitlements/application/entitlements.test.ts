import { describe, expect, it } from "vitest";
import { Refusal } from "../../../platform/errors/index.ts";
import {
  AccessChangeRefused,
  changeAccess,
  checkEntitlement,
  entitlementsOf,
  listUsers,
} from "./entitlements.ts";
import type { AccessAuditEntry, AccessHolder, EntitlementStore } from "./ports.ts";

const now = new Date("2026-12-07T12:00:00Z");
const until = new Date("2027-01-01T00:00:00Z");

const memoryStore = (users: AccessHolder[]) => {
  const byId = new Map(users.map((user) => [user.id, user]));
  const audit: AccessAuditEntry[] = [];
  const store: EntitlementStore = {
    accessUntilOf: async (id) => byId.get(id)?.accessUntil ?? null,
    findByEmail: async (email) => byId.get(email.split("@")[0] ?? "") ?? null,
    findById: async (id) => byId.get(id) ?? null,
    changeAccessUntil: async (id, before, after, entry) => {
      const user = byId.get(id);
      if (!user || user.accessUntil?.getTime() !== before?.getTime()) return false;
      byId.set(id, { ...user, accessUntil: after });
      audit.push(entry);
      return true;
    },
  };
  return { store, byId, audit };
};

const ann: AccessHolder = { id: "ann", role: "user", accessUntil: until };
const root: AccessHolder = { id: "root", role: "admin", accessUntil: null };
const deps = (store: EntitlementStore) => ({ store, now: () => now });

describe("checkEntitlement", () => {
  it("follows the user's stored access-until date", async () => {
    const { store } = memoryStore([ann, { id: "old", role: "user", accessUntil: now }]);
    expect(await checkEntitlement(deps(store), ann, "data")).toEqual({ ok: true });
    expect(await checkEntitlement(deps(store), { id: "old", role: "user" }, "data")).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("opens everything to an admin without a date", async () => {
    const { store } = memoryStore([root]);
    expect(await checkEntitlement(deps(store), root, "data")).toEqual({ ok: true });
    expect(await entitlementsOf(deps(store), root)).toEqual({ data: true });
  });
});

describe("changeAccess", () => {
  it("sets a new date and audits it with before and after", async () => {
    const { store, byId, audit } = memoryStore([ann]);
    const later = new Date("2027-03-01T00:00:00Z");

    await changeAccess(deps(store), {
      email: " Ann@example.com",
      change: { kind: "until", until: later },
      actorId: null,
    });

    expect(byId.get("ann")?.accessUntil).toEqual(later);
    expect(audit).toEqual([
      {
        actorId: null,
        action: "access.changed",
        targetType: "user",
        targetId: "ann",
        before: { accessUntil: until.toISOString() },
        after: { accessUntil: later.toISOString() },
      },
    ]);
  });

  it("ends access now and audits it", async () => {
    const { store, byId, audit } = memoryStore([ann]);
    await changeAccess(deps(store), { email: "ann@x", change: { kind: "end" }, actorId: null });

    expect(byId.get("ann")?.accessUntil).toEqual(now);
    expect(audit.map((entry) => entry.action)).toEqual(["access.ended"]);
  });

  it.each([
    ["an unknown address", "nobody@x", { kind: "end" } as const, "noAccount"],
    ["an admin", "root@x", { kind: "end" } as const, "permanent"],
    ["a past date", "ann@x", { kind: "until", until: now } as const, "inPast"],
  ])("refuses %s and writes nothing", async (_name, email, change, problem) => {
    const { store, audit } = memoryStore([ann, root]);
    const refused = changeAccess(deps(store), { email, change, actorId: null });
    await expect(refused).rejects.toBeInstanceOf(AccessChangeRefused);
    await expect(refused).rejects.toBeInstanceOf(Refusal);
    await expect(refused).rejects.toMatchObject({ problem });
    expect(audit).toEqual([]);
  });

  it("refuses when another change won the race", async () => {
    const { store, audit } = memoryStore([ann]);
    const lost = { ...store, changeAccessUntil: async () => false };
    await expect(
      changeAccess(deps(lost), { email: "ann@x", change: { kind: "end" }, actorId: null }),
    ).rejects.toMatchObject({ problem: "conflict" });
    expect(audit).toEqual([]);
  });
});

describe("changeAccess by account ID", () => {
  it("changes the same way as by email, with the acting admin in the audit record", async () => {
    const { store, byId, audit } = memoryStore([ann]);
    const later = new Date("2027-03-01T00:00:00Z");
    await changeAccess(deps(store), {
      userId: "ann",
      change: { kind: "until", until: later },
      actorId: "root",
    });
    expect(byId.get("ann")?.accessUntil).toEqual(later);
    expect(audit).toEqual([expect.objectContaining({ actorId: "root", action: "access.changed" })]);
  });

  it("refuses an unknown ID and an admin", async () => {
    const { store } = memoryStore([root]);
    const change = { kind: "end" } as const;
    await expect(
      changeAccess(deps(store), { userId: "nobody", change, actorId: "root" }),
    ).rejects.toMatchObject({ problem: "noAccount" });
    await expect(
      changeAccess(deps(store), { userId: "root", change, actorId: "root" }),
    ).rejects.toMatchObject({ problem: "permanent" });
  });
});

describe("listUsers", () => {
  it("adds each entry's status and passes the page through", async () => {
    const entry = {
      email: "x@x",
      invitedBy: null,
      createdAt: now,
      expiresAt: null,
      blockedAt: null,
      lastSignInAt: null,
    };
    const link = { kind: "invite" as const, role: "user" as const, accessUntil: until };
    const entries = [
      { ...entry, kind: "user" as const, id: "ann", role: "user" as const, accessUntil: until },
      { ...entry, kind: "user" as const, id: "old", role: "user" as const, accessUntil: now },
      { ...entry, kind: "user" as const, id: "root", role: "admin" as const, accessUntil: null },
      {
        ...entry,
        kind: "user" as const,
        id: "shut",
        role: "user" as const,
        accessUntil: until,
        blockedAt: now,
      },
      { ...entry, ...link, id: "i1", expiresAt: new Date("2026-12-08T00:00:00Z") },
      { ...entry, ...link, id: "i2", expiresAt: now },
    ];
    const page = { limit: 4, cursor: { createdAt: now, id: "z" } };
    const listAccounts = async (asked: { cursor?: unknown; limit: number }) => {
      expect(asked).toEqual(page);
      return { entries, more: true };
    };
    const result = await listUsers({ listAccounts, now: () => now }, page);
    expect(result.more).toBe(true);
    expect(result.users.map(({ id, status }) => [id, status])).toEqual([
      ["ann", "active"],
      ["old", "accessEnded"],
      ["root", "active"],
      ["shut", "blocked"],
      ["i1", "invited"],
      ["i2", "expired"],
    ]);
  });
});
