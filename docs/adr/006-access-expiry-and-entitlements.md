# ADR-006: Access expiry and the entitlements module

**Status:** Accepted
**Date:** 2026-12-07
**Deciders:** Artsiom, Klim, Oleh (Smart Bet team)

Amends [ADR-005](005-accounts-and-sessions.md) sections "Invites" and "Roles and permissions", and
refines [ADR-003](003-architecture-principles.md) section 9 "Users, Access and Billing" (feature
access decided in one place). Where they disagree, this ADR wins.

## Context

The closed beta grants access for a limited time ([SMA-36](https://linear.app/smart-bet/issue/SMA-36)):
an admin decides until when each user may use the product, and the API must refuse data after
that. ADR-003 asks for feature access to be decided in one place, ready for plans; ADR-005 gives
every route a permission or public declaration but says nothing about time-limited access. No data
routes exist yet, so the rule must be built into how routes are declared.

## Options Considered

**Where the decision lives**

1. In the access module, next to permissions. Mixes "who may do what" with "until when", and
   plans would grow it further.
2. **A separate entitlements module** that answers "may this user use feature X now?". Access
   stays about accounts and permissions; plans extend entitlements later.

**How routes ask**

1. Each data handler calls a check. Easy to forget.
2. Classify data routes by path prefix. A path is easy to get wrong and says nothing about who can
   call the route.
3. **A declaration in the route table**, next to the permission, checked by the route-policy test.

**Users without a date**

1. No date means no limit. Any missing date, including a bug, grants access forever.
2. **No date means no access** for anyone whose role does not grant permanent access.

## Decision

### Access-until dates

- Each user has an `accessUntil`. An admin enters the last day with access, `YYYY-MM-DD`, read as
  that day in UTC (ADR-003 section 3: timestamps are UTC). It is stored as the first moment
  without access, the next day at 00:00 UTC; access lasts while `now < accessUntil`. Today is
  accepted, an earlier day is refused.
- Deny by default: a user whose role is not permanent and who has no date has no access. This
  includes accounts created before this change; an operator gives them a date with `access
  --until`, and unused invites without a date are issued again.
- Permissions (ADR-003: code checks permissions, never role names): `access.permanent`, admin
  only, means access never ends; admins have no date. `account.read`, held by every role, covers
  reading one's own account.

### Invites

- An invite carries `accessUntil`: required for a role without `access.permanent`, refused for one
  with it. Sign-up copies it to the user inside the sign-up transaction, and the `invite.created`
  and `invite.used` audit records carry it. Users cannot set it themselves.
- Operator command: `invite --email <address> --access-until <YYYY-MM-DD>`. Admin route:
  `POST /api/admin/invites` with `{ email, accessUntil: "YYYY-MM-DD" }`. A malformed or missing
  date answers 400 `BAD_REQUEST`; a date that has passed answers 400 `ACCESS_UNTIL_INVALID`.

### Changing access

- Operator command: `access --email <address> (--until <YYYY-MM-DD> | --end)`. `--until` sets a
  new last day, `--end` ends access now. It refuses admins, works while the accounts flag is off,
  and, like `invite`, is audited with no actor: `access.changed` or `access.ended`, with the date
  before and after, in the same transaction as the change.
  [SMA-42](https://linear.app/smart-bet/issue/SMA-42) adds the same actions to the admin area.

### The entitlements module

- `packages/core/src/modules/entitlements/` decides "may this user use feature X now?". v1 has
  one feature, `data`, and one rule: the access-until date. Plans will extend this module, not the
  routes that ask it.
- It writes the `access_until` column of the `user` table and the `audit_record` table, both
  created by the access module; it depends on access only through its public `index.ts`, never the
  other way round.
- Every route that a role without `access.permanent` can call declares, as its second handler
  (right after its permission), `requireEntitlement(feature)` or, for a route that serves no
  product data, `noEntitlement()`. Admin-only and public routes declare none. A refused request
  answers 403 `ACCESS_EXPIRED` in the standard error shape.
- Web learns the decision from `GET /api/me/entitlements` (`{ features: { data: boolean } }`,
  behind the accounts flag), called by server components like `get-session`, not through the
  auth proxy. Signed-in pages call `requireActiveAccount()`, which sends a user whose access has
  ended to `/access-ended`; that screen tells them to contact the administrator and lets them sign
  out.

## Consequences

- Positive: one place decides access, ready for plans; a data route cannot forget the check
  without failing a test; a missing date cannot grant access.
- Negative: accounts created before this change lose access until an operator gives them a date.
  Each data request costs one more lookup of the user's date. For users east of UTC, access ends
  in the early morning of the next local day.

## Enforcement

- `apps/api/src/routes.test.ts`: every route a non-permanent role can call declares an
  entitlement as its second handler.
- `scripts/entitlement-checks.test.ts`, a backstop: no source file outside the entitlements module
  compares an access-until date or answers `ACCESS_EXPIRED`.
- Integration tests (`apps/api/src/entitlements.int.test.ts`, `apps/api/src/access.int.test.ts`):
  403 after the date, admins never refused, invites without a valid date refused, the date copied
  on sign-up, changes audited in the same transaction, users unable to change their own date.
