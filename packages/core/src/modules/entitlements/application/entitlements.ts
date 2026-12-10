import { type Feature, features, type UserStatus } from "@smart-bet/contracts";
import { Refusal } from "../../../platform/errors/index.ts";
import {
  type AccountCursor,
  type AccountEntry,
  hasPermission,
  normalizeEmail,
  type SessionUser,
} from "../../access/index.ts";
import {
  type AccessChange,
  applyChange,
  type ChangeProblem,
  type Decision,
  decide,
  type Holder,
  statusOf,
} from "../domain/entitlement.ts";
import type { Clock, EntitlementStore } from "./ports.ts";

export type EntitlementDeps = { store: EntitlementStore; now: Clock };

// Code asks for a permission, never a role name (ADR-003, "Users, Access and Billing").
const isPermanent = (user: Pick<SessionUser, "role">) =>
  hasPermission(user.role, "access.permanent");

async function holderOf(deps: EntitlementDeps, user: SessionUser): Promise<Holder> {
  const permanent = isPermanent(user);
  // An admin's access never ends, so there is nothing to look up.
  return { permanent, accessUntil: permanent ? null : await deps.store.accessUntilOf(user.id) };
}

/** May this signed-in user use the feature now? */
export async function checkEntitlement(
  deps: EntitlementDeps,
  user: SessionUser,
  feature: Feature,
): Promise<Decision> {
  return decide(await holderOf(deps, user), feature, deps.now());
}

/** Every feature and whether the signed-in user may use it now. */
export async function entitlementsOf(
  deps: EntitlementDeps,
  user: SessionUser,
): Promise<Record<Feature, boolean>> {
  const holder = await holderOf(deps, user);
  const now = deps.now();
  return Object.fromEntries(
    features.map((feature) => [feature, decide(holder, feature, now).ok]),
  ) as Record<Feature, boolean>;
}

export type AccessChangeProblem = ChangeProblem | "noAccount" | "conflict";

export class AccessChangeRefused extends Refusal<AccessChangeProblem> {
  override name = "AccessChangeRefused";
  /** `message` replaces the default one, e.g. for a lookup by ID rather than email. */
  constructor(problem: AccessChangeProblem, message?: string) {
    super(
      problem,
      message ??
        {
          noAccount: "No account has this email address",
          permanent: "This account's access never ends; it cannot be changed",
          inPast: "The access-until date has already passed",
          alreadyEnded: "This account's access has already ended",
          conflict: "The access changed at the same time; try again",
        }[problem],
    );
  }
}

/** The account by its email address (operator command) or its ID (admin area). */
export type ChangeAccessInput = ({ email: string } | { userId: string }) & {
  change: AccessChange;
  actorId: string | null;
};

/**
 * Operator and admin use case: give a user's access a new end date, or end it now. The change and
 * its audit record commit together. Throws AccessChangeRefused, writing nothing, when the change
 * does not apply.
 */
export async function changeAccess(deps: EntitlementDeps, input: ChangeAccessInput) {
  const now = deps.now();
  const user =
    "userId" in input
      ? await deps.store.findById(input.userId)
      : await deps.store.findByEmail(normalizeEmail(input.email));
  if (!user)
    throw "userId" in input
      ? new AccessChangeRefused("noAccount", "No account has this ID")
      : new AccessChangeRefused("noAccount");
  const result = applyChange(
    { permanent: isPermanent(user), accessUntil: user.accessUntil },
    input.change,
    now,
  );
  if (!result.ok) throw new AccessChangeRefused(result.problem);
  const changed = await deps.store.changeAccessUntil(
    user.id,
    user.accessUntil,
    result.accessUntil,
    {
      actorId: input.actorId,
      action: input.change.kind === "end" ? "access.ended" : "access.changed",
      targetType: "user",
      targetId: user.id,
      before: { accessUntil: user.accessUntil?.toISOString() ?? null },
      after: { accessUntil: result.accessUntil.toISOString() },
    },
  );
  if (!changed) throw new AccessChangeRefused("conflict");
  return { userId: user.id, accessUntil: result.accessUntil };
}

/** An entry of the users screen, with where it stands now. */
export type UserListing = AccountEntry & { status: UserStatus };

/**
 * Admin use case: one page of accounts and pending invites from the access module, each with its
 * status, decided here like every other access decision.
 */
export async function listUsers(
  deps: {
    listAccounts: (page: {
      cursor?: AccountCursor | undefined;
      limit: number;
    }) => Promise<{ entries: AccountEntry[]; more: boolean }>;
    now: Clock;
  },
  page: { cursor?: AccountCursor | undefined; limit: number },
): Promise<{ users: UserListing[]; more: boolean }> {
  const now = deps.now();
  const { entries, more } = await deps.listAccounts(page);
  return {
    users: entries.map((entry) => {
      const holder = { permanent: isPermanent(entry), accessUntil: entry.accessUntil };
      const status =
        entry.kind === "invite"
          ? statusOf({ kind: "invite", expiresAt: entry.expiresAt, ...holder }, now)
          : statusOf({ kind: "user", blocked: entry.blockedAt !== null, ...holder }, now);
      return { ...entry, status };
    }),
    more,
  };
}
