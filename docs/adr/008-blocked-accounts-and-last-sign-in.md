# ADR-008: Blocked accounts and the last sign-in

**Status:** Proposed
**Date:** 2026-12-08
**Deciders:** Artsiom, Klim, Oleh (Smart Bet team)

Amends [ADR-005](005-accounts-and-sessions.md) sections "Sessions and the web app" and
"Enforcement". It changes no other section of ADR-005, no other ADR and no tool choice in
[ADR-002](002-technology-stack.md). Where they disagree, this ADR wins.

## Context

During the closed beta an admin must be able to stop a user at once, without losing the date
until which the user has access, and undo it later
([SMA-73](https://linear.app/smart-bet/issue/SMA-73)). The admin also wants to see who actually
uses the beta, so each account's last sign-in is shown. Under ADR-005 a session ends by expiry,
sign-out or a password reset, and under [ADR-007](007-admin-app.md) when the admin app ends the
session of a non-admin who signed in there; never by an admin's decision about the account. Ending access ([ADR-006](006-access-expiry-and-entitlements.md))
refuses product data but keeps the session and loses the date.

## Options Considered

**Where the block lives**

1. **Better Auth's admin plugin** (`banned` and a ban hook). It also adds its own
   `/api/auth/admin/*` routes (create user, set role, impersonate, …), reachable through both
   frontends' auth proxies and checked by the plugin's own roles rather than our permission map.
   Its create-user route also bypasses the invite path.
2. **An entitlement rule.** A blocked user would keep a session and still reach every route that
   serves no product data, and ADR-006's single access rule would grow a second meaning.
3. **Our own `blocked_at` column on the user**, written by an admin route, with a Better Auth hook
   that refuses sessions to a blocked account.

**Closing the race between a sign-in and a block.** A sign-in checks the account, then stores its
session; a block that commits in between deletes the sessions it sees, but not the one stored
after it.

1. A database trigger on session inserts. Enforced for every writer, but its error reaches Better
   Auth as a failed insert, which answers 500 rather than a refusal.
2. **A second check after the insert**, reading the account under a share lock, which ends the new
   session and refuses the sign-in when the account is blocked.

Option 3 and the second check are chosen.

## Decision

### Blocking

Amends ADR-005 "Sessions and the web app":

- An account is blocked while `user.blocked_at` is set. Admins block and unblock through
  `POST /api/admin/users/{id}/block` and `/unblock`, permission `users.block`, admin only. No
  Better Auth plugin is added.
- A blocked account gets no session, however one would be created. Better Auth's session-creation
  hooks call the access module's `assertMaySignIn`, which reads the account through a port, as the
  invite hooks call `checkInvite`. The API answers 403 `USER_BLOCKED` only after the password
  was checked, so only the account's owner can learn that it is blocked. The sign-in forms do not
  show a message of their own for it yet
  ([SMA-77](https://linear.app/smart-bet/issue/SMA-77)).
- A block sets `blocked_at`, deletes every session of the account and writes the `user.blocked`
  audit record in one transaction; an unblock clears `blocked_at` and writes `user.unblocked`.
  Of two blocks, or two unblocks, of the same account at the same moment one wins; the other
  answers 409 (`USER_ALREADY_BLOCKED`, `USER_NOT_BLOCKED`) and writes nothing.
- The race is closed by order and locks: the block updates the user row before it deletes the
  sessions, and the sign-in checks again after storing its session, reading `blocked_at` with
  `FOR SHARE`, which waits for a block in progress. Whichever runs second sees the other's work:
  either the block's delete finds the new session, or the second check finds the block, ends the
  session and refuses the sign-in. The second check runs after the session's transaction commits,
  outside any transaction. The check before the insert is a plain read without a lock: it can run
  inside a transaction Better Auth holds on another connection (sign-up, a password change), where
  waiting for a lock could deadlock without Postgres noticing.
- A block is not an entitlement rule: it decides whether a session may exist, not which features a
  session may use, and it leaves `accessUntil` unchanged, so unblocking restores the same access.
  ADR-006 is therefore not amended; the users screen still shows a blocked account's status as
  `blocked`, decided with the other statuses in the entitlements module.
- Admin accounts cannot be blocked by any route or command (409 `BLOCK_ADMIN`; an admin's own
  account answers `BLOCK_SELF`), just as their access cannot be changed: admin access stays with
  the operator commands.
- The permission `users.block` and the audit actions `user.blocked` and `user.unblocked` are added
  under ADR-005's rules for roles and audit, which this ADR does not amend.

### The last sign-in

- Each successful `/sign-in/email` stores the time (UTC) on the user. Sign-up, which also opens a
  session, and the `create-admin` command do not count. It is shown on the users screen and is not
  audited: it is a fact about use, not an access change. Recording it is best effort: a failed
  write is logged and never fails the sign-in.

## Consequences

- Positive: an admin can shut an account out at once and undo it without losing its access date;
  no Better Auth routes beyond ADR-005's; every block and unblock is audited, in the same
  transaction as ending the sessions.
- Negative: every session creation costs two more reads of the user row; the hooks depend on
  Better Auth running `session.create.after` after the session is stored, so a Better Auth upgrade
  needs the integration tests to pass. A record of each sign-in also changes the user's
  `updatedAt`.

## Enforcement

Amends ADR-005 "Enforcement":

- Integration tests (`apps/api/src/users.int.test.ts`): a block ends existing sessions and refuses
  sign-in; unblocking restores sign-in with the same access date; both actions are audited; a
  failed audit write leaves the account unblocked; admins cannot be blocked; of simultaneous
  blocks, and of simultaneous unblocks, exactly one succeeds; a block stored between a sign-in's
  check and its session insert still refuses that sign-in; a sign-in made while a block is held
  open waits for it and is refused; the last sign-in is recorded on sign-in only.
- The route-policy test (`apps/api/src/routes.test.ts`) and the existing "every admin route answers
  403 to a `user`" test cover the new routes.
- Reviewer judgment: `setBlocked` updates the user row before it deletes the sessions; the check
  after the session insert reads with `FOR SHARE` and the one before it without a lock; the check
  after runs once the session's transaction has committed (Better Auth's
  `queueAfterTransactionHook`); the 409 refusals stay as above (`BLOCK_SELF`, `BLOCK_ADMIN`,
  `USER_ALREADY_BLOCKED`, `USER_NOT_BLOCKED`).
