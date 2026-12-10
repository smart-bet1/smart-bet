import { describe, expect, it } from "vitest";
import { Refusal } from "../../../platform/errors/index.ts";
import { assertMaySignIn, BlockRefused, blockUser, SignInBlocked, unblockUser } from "./blocks.ts";
import type { AuditEntry, BlockStore, BlockTarget } from "./ports.ts";

const now = new Date("2026-12-07T12:00:00Z");

const memoryStore = (users: BlockTarget[]) => {
  const rows = new Map(users.map((user) => [user.id, user]));
  const audit: AuditEntry[] = [];
  const store: BlockStore = {
    findById: async (id) => rows.get(id) ?? null,
    setBlocked: async (id, blockedAt, entry) => {
      const user = rows.get(id);
      if (!user || (user.blockedAt === null) === (blockedAt === null)) return false;
      rows.set(id, { ...user, blockedAt });
      audit.push(entry);
      return true;
    },
  };
  return { store, rows, audit };
};

const deps = (store: BlockStore) => ({ store, now: () => now });

describe("blockUser and unblockUser", () => {
  it("block, then unblock, each audited with the actor", async () => {
    const { store, rows, audit } = memoryStore([{ id: "ann", role: "user", blockedAt: null }]);
    expect(await blockUser(deps(store), { userId: "ann", actorId: "root" })).toEqual({
      userId: "ann",
      blockedAt: now,
    });
    expect(rows.get("ann")?.blockedAt).toEqual(now);
    expect(await unblockUser(deps(store), { userId: "ann", actorId: "root" })).toEqual({
      userId: "ann",
      blockedAt: null,
    });
    expect(audit).toEqual([
      {
        actorId: "root",
        action: "user.blocked",
        targetType: "user",
        targetId: "ann",
        before: { blockedAt: null },
        after: { blockedAt: now.toISOString() },
      },
      {
        actorId: "root",
        action: "user.unblocked",
        targetType: "user",
        targetId: "ann",
        before: { blockedAt: now.toISOString() },
        after: { blockedAt: null },
      },
    ]);
  });

  it.each([
    ["the actor's own account", blockUser, "root", "self"],
    ["another admin", blockUser, "boss", "admin"],
    ["an unknown account", blockUser, "nobody", "noAccount"],
    ["a blocked account", blockUser, "shut", "alreadyBlocked"],
    ["an unknown account", unblockUser, "nobody", "noAccount"],
    ["an account that is not blocked", unblockUser, "ann", "notBlocked"],
  ] as const)("refuses %s, writing nothing", async (_name, write, userId, problem) => {
    const { store, audit } = memoryStore([
      { id: "root", role: "admin", blockedAt: null },
      { id: "ann", role: "user", blockedAt: null },
      { id: "shut", role: "user", blockedAt: now },
      { id: "boss", role: "admin", blockedAt: null },
    ]);
    const refused = write(deps(store), { userId, actorId: "root" });
    await expect(refused).rejects.toBeInstanceOf(BlockRefused);
    await expect(refused).rejects.toBeInstanceOf(Refusal);
    await expect(refused).rejects.toMatchObject({ problem });
    expect(audit).toEqual([]);
  });

  it("refuses when another admin changed the account meanwhile", async () => {
    const { store } = memoryStore([{ id: "ann", role: "user", blockedAt: null }]);
    const losing: BlockStore = { ...store, setBlocked: async () => false };
    await expect(blockUser(deps(losing), { userId: "ann", actorId: "root" })).rejects.toMatchObject(
      { problem: "alreadyBlocked" },
    );
  });
});

describe("assertMaySignIn", () => {
  it("refuses a blocked account only, asking with or without the lock as told", async () => {
    const blocked = new Set(["shut"]);
    const asked: boolean[] = [];
    const gate = {
      isBlocked: async (id: string, { waitForBlock }: { waitForBlock: boolean }) => {
        asked.push(waitForBlock);
        return blocked.has(id);
      },
    };
    for (const waitForBlock of [false, true]) {
      await expect(assertMaySignIn({ gate }, "ann", { waitForBlock })).resolves.toBeUndefined();
      await expect(assertMaySignIn({ gate }, "shut", { waitForBlock })).rejects.toBeInstanceOf(
        SignInBlocked,
      );
    }
    expect(asked).toEqual([false, false, true, true]);
  });
});
