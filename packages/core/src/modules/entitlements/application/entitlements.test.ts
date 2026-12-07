import { describe, expect, it } from "vitest";
import {
  AccessChangeRefused,
  changeAccess,
  checkEntitlement,
  entitlementsOf,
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
