# ADR-005: Accounts, sessions and invites

**Status:** Proposed
**Date:** 2026-12-07
**Deciders:** Artsiom, Klim, Oleh (Smart Bet team)

Refines [ADR-003](003-architecture-principles.md) section 9 "Users, Access and Billing" for
accounts, as its "Detailed ADRs to Follow" promises for auth. It changes no tool choice in
[ADR-002](002-technology-stack.md) (Better Auth, its built-in `rateLimit` with database storage).

## Context

The v1 product is a closed beta: only invited people may have an account, and an admin controls
access ([SMA-19](https://linear.app/smart-bet/issue/SMA-19)). Better Auth provides email and
password accounts, sessions, password reset and rate limiting, but no invites. The web app
(Next.js) and the API (Hono) run on different origins, while sessions are cookies. The rate
limiter counts per client IP, and hosting, with its proxies, is not chosen yet
([SMA-10](https://linear.app/smart-bet/issue/SMA-10)).

## Options Considered

**Invite-only sign-up**

1. Better Auth's `disableSignUp`, with accounts created by our own code. It also blocks Better
   Auth's server-side sign-up, so we would re-implement hashing, account linking and sessions.
2. Our own sign-up endpoint next to Better Auth. It sits outside Better Auth's rate limiter and
   duplicates its validation.
3. **Better Auth's sign-up, gated by hooks.** A request hook refuses sign-up without a usable
   invite; a user-creation hook uses the invite up inside the sign-up transaction.

**Sessions across origins**

1. Cookies set by the API on its own origin, read by web with CORS and `SameSite=None`.
   Cross-site cookies are fragile in browsers and need CORS on every auth route.
2. Bearer tokens kept by the web app. Tokens readable by scripts; more to get wrong.
3. **A same-origin proxy.** Web serves `/api/auth/*` and forwards it to the API, so cookies are
   first-party to the web origin.

**First admin**

1. A public "first user becomes admin" route. One race away from a stranger owning the system.
2. **An operator command** that needs database access.

## Decision

### Invites

- Only an invite creates an account. It is bound to one email address, single use and expiring;
  only the SHA-256 of its token is stored. An invite carries the role the account gets.
- Sign-up is Better Auth's own `/sign-up/email` with an extra `inviteToken`:
  - a request hook answers `INVITE_INVALID` unless the token is a usable invite for that address,
    before Better Auth looks the address up, so sign-up never reveals which addresses have
    accounts;
  - a user-creation hook marks the invite used and writes its audit record through Better Auth's
    transaction-bound adapter. The user, credentials, session, used invite and audit record
    commit or roll back together. The hook runs for every user creation and denies by default.
- The request body cannot set a role; the invite decides it.
- Admins invite through `POST /api/admin/invites` (permission `users.invite`), which creates
  `user` invites only. The route has no rate limit of its own: it is admin-only and audited, and
  ADR-002 chooses a general API limiter only when one is needed.

### Roles and permissions

- Roles are `user` and `admin`; the role-to-permission map is one place in the access module
  (ADR-003 section 9). Every route declares, as its first handler, a permission or that it is
  public; a test reads the route table and fails on any route that does not.
- Roles are a PostgreSQL enum, so the database refuses an unknown role. A new role therefore
  needs a migration as well as the one change to the map.

### First admin

- Admins are created only by the operator command `create-admin`, never over HTTP. It takes the
  same invite path as a person, without sending or printing the invite, ends the session that
  sign-up opens, and works while the accounts flag is off.

### Sessions and the web app

- Sessions are Better Auth cookie sessions on the web origin. The browser calls `/api/auth/*`
  on the web app, which forwards to the API; Better Auth's base URL is the web origin, which is
  its only trusted origin for cookie-carrying writes.
- Server components ask the API for the session with the browser's cookies.
- The API is not exposed publicly: browsers reach it only through the web app. Its own
  cookie-authenticated routes outside Better Auth (`/api/admin/*`) still accept writes only from
  the web origin and only as JSON.
- A password reset ends every session of the account. Sign-out from all devices ends them on
  request.

### Client IP and rate limits

- Better Auth's limiter counts per client IP, read from `X-Forwarded-For`. The web app never
  forwards the client's own header: it resolves the client IP from one configured trusted source
  (a header its edge proxy sets, or a number of trusted proxy hops in `X-Forwarded-For`) and sends
  exactly that address. Production refuses to start without a source; development counts every
  request as one local client. The API trusts the address because only the web app reaches it.
- Sign-in, sign-up and password-reset requests have their own limits; other auth routes share
  Better Auth's general one.

### Settings

- Lifetimes (session, reset link, invite), the shortest password and the rate limits are typed
  config values with defaults. The team set the v1 values; most are Better Auth's own defaults,
  and the invite lasts 7 days. The values live in `.env.example`, not here.
- An unset `NODE_ENV` counts as production. Production requires an https web origin and a
  cookie-signing secret.

### Mail

- Invite and reset emails go through a mail interface. In development a transport prints them,
  links included; nowhere else may a token appear in output. Without a transport, sending fails,
  and the API refuses to start with accounts on.
- For now mail is sent within the request. With the real provider
  ([SMA-10](https://linear.app/smart-bet/issue/SMA-10)) it becomes a pg-boss job following claim →
  call → record (ADR-003 section 6).

### Audit

- Creating and using an invite write audit records in the same transaction as the change
  (ADR-003 section 9). The audit table rejects updates, deletes and truncation.

## Consequences

- Positive: Better Auth's own validation, hashing, sessions and limiter cover sign-up; an invite
  cannot be burned by a failed sign-up; no cross-site cookies or CORS; no public path to admin.
- Negative: the hooks depend on Better Auth internals (its transaction-bound adapter and hook
  order), so a Better Auth upgrade needs the integration tests to pass before it lands. Every
  deployment must configure a trusted client-IP source and keep the API private. A role change
  needs a migration.

## Enforcement

- Integration tests (`apps/api/src/access.int.test.ts`): sign-up without, with a used, expired or
  foreign invite fails; a failed sign-up leaves the invite unused; every admin route answers 403
  to a `user`; sign-in, sign-up and reset are rate-limited; a reset ends old sessions.
- Unit tests: the route-policy test (`apps/api/src/routes.test.ts`), the proxy's client-IP and
  path rules, and config validation.
- Reviewer judgment: the API stays private in each hosting setup.
