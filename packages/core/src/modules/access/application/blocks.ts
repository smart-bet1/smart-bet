import { Refusal } from "../../../platform/errors/index.ts";
import { hasPermission } from "../domain/permissions.ts";
import type { BlockStore, Clock, SignInGate } from "./ports.ts";

export type BlockDeps = { store: BlockStore; now: Clock };

export type BlockProblem = "noAccount" | "self" | "admin" | "alreadyBlocked" | "notBlocked";

export class BlockRefused extends Refusal<BlockProblem> {
  override name = "BlockRefused";
  constructor(problem: BlockProblem) {
    super(
      problem,
      {
        noAccount: "No account has this ID",
        self: "An admin cannot block themselves",
        admin: "An admin cannot be blocked; admins are managed by the operator commands",
        alreadyBlocked: "This account is already blocked",
        notBlocked: "This account is not blocked",
      }[problem],
    );
  }
}

export type BlockInput = { userId: string; actorId: string };

/**
 * Admin use case: the account can no longer sign in and every session it has ends, in the same
 * transaction as the audit record. Its access-until date stays as it is. Throws BlockRefused,
 * writing nothing, when the block does not apply.
 */
export async function blockUser(deps: BlockDeps, input: BlockInput) {
  // Checked first: an admin locking themselves out has nobody to undo it from the admin area.
  if (input.userId === input.actorId) throw new BlockRefused("self");
  const user = await deps.store.findById(input.userId);
  if (!user) throw new BlockRefused("noAccount");
  // Admin accounts stay with the operator commands, like their access dates.
  if (hasPermission(user.role, "admin.access")) throw new BlockRefused("admin");
  if (user.blockedAt) throw new BlockRefused("alreadyBlocked");
  const blockedAt = deps.now();
  const blocked = await deps.store.setBlocked(user.id, blockedAt, {
    actorId: input.actorId,
    action: "user.blocked",
    targetType: "user",
    targetId: user.id,
    before: { blockedAt: null },
    after: { blockedAt: blockedAt.toISOString() },
  });
  if (!blocked) throw new BlockRefused("alreadyBlocked");
  return { userId: user.id, blockedAt };
}

/** Admin use case: the account may sign in again, with the access it had. Audited like a block. */
export async function unblockUser(deps: BlockDeps, input: BlockInput) {
  const user = await deps.store.findById(input.userId);
  if (!user) throw new BlockRefused("noAccount");
  if (!user.blockedAt) throw new BlockRefused("notBlocked");
  const unblocked = await deps.store.setBlocked(user.id, null, {
    actorId: input.actorId,
    action: "user.unblocked",
    targetType: "user",
    targetId: user.id,
    before: { blockedAt: user.blockedAt.toISOString() },
    after: { blockedAt: null },
  });
  if (!unblocked) throw new BlockRefused("notBlocked");
  return { userId: user.id, blockedAt: null };
}

export class SignInBlocked extends Error {
  static readonly message = "This account is blocked; ask the administrator";
  override name = "SignInBlocked";
  constructor() {
    super(SignInBlocked.message);
  }
}

/**
 * Whether the account may have a session: refused while it is blocked. Asked before a session is
 * created, and again after it is stored with `waitForBlock`, so a block that lands in between
 * still ends it.
 */
export async function assertMaySignIn(
  deps: { gate: SignInGate },
  userId: string,
  options: { waitForBlock: boolean },
) {
  if (await deps.gate.isBlocked(userId, options)) throw new SignInBlocked();
}
