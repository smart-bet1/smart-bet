# ADR-005: Accounts, sessions and invites

**Status:** Accepted, amended by [ADR-006](006-access-expiry-and-entitlements.md),
[ADR-007](007-admin-app.md), [ADR-008](008-blocked-accounts-and-last-sign-in.md),
[ADR-009](009-email-provider.md), [ADR-010](010-session-reads-not-rate-limited.md)
**Date:** 2026-12-07
**Deciders:** Artsiom, Klim, Oleh (Smart Bet team)

Refines [ADR-003](003-architecture-principles.md) section 9 "Users, Access and Billing" for
accounts, as its "Detailed ADRs to Follow" promises for auth, and amends ADR-003 (as amended by
[ADR-004](004-platform-code-and-flag-delivery.md)) where accounts need an exception:

- section 1 "Shape of the System" and section 5 "API Conventions": web proxies `/api/auth/*` to
  the API, and server components ask for the session with a plain `fetch` to Better Auth's
  `get-session`, not the typed Hono client (Better Auth's routes are not Hono routes);
- section 5 "API Conventions": Better Auth's routes keep Better Auth's own request validation and
  error shape (`{ code, message }`), not our Zod schemas and error shape;
- section 6 "Background Work": invite and reset emails are sent within the request until
  [SMA-10](https://linear.app/smart-bet/issue/SMA-10) makes sending a claim → call → record job.

It changes no tool choice in [ADR-002](002-technology-stack.md) (Better Auth, its built-in
`rateLimit` with database storage). Where they disagree, this ADR wins.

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
  ADR-002 chooses a general API limiter only when one is needed. It is not proxied by web yet;
  it stays for the admin UI ([SMA-42](https://linear.app/smart-bet/issue/SMA-42)), which will
  call it.
- Until then, operators invite with the command `invite --email <address>`: the same use case
  as the route, audited with no actor, mailed through the mail interface and never printed. It
  refuses, before writing anything and with a non-zero exit, when no mail transport is configured
  or the accounts flag is off (the link would lead to a missing page). `create-admin` works with
  the flag off.

### Roles and permissions

- Roles are `user` and `admin`; the role-to-permission map is one place in the access module
  (ADR-003 section 9). Every route declares, as its first handler, a permission or that it is
  public; a test reads the route table and fails on any route that does not.
- Roles are a PostgreSQL enum, so the database refuses an unknown role. A new role therefore
  needs a migration as well as the one change to the map.

### First admin

- Admins are created only by the operator command `create-admin`, never over HTTP. It refuses an
  address that already has an account, takes the same invite path as a person, without sending
  or printing the invite, ends the session that sign-up opens, and works while the accounts flag
  is off.

### Sessions and the web app

- Sessions are Better Auth cookie sessions on the web origin. The browser calls `/api/auth/*`
  on the web app, which forwards to the API; Better Auth's base URL is the web origin, which is
  its only trusted origin for cookie-carrying writes.
- Server components ask the API for the session with the browser's cookies (a plain `fetch` to
  `get-session`, see the amendment above).
- `infrastructure/better-auth.ts` calls the module's application use cases (`checkInvite`,
  `redeemInvite`) from Better Auth's hooks: it is an inbound adapter, like an HTTP handler, so
  infrastructure calling application is intended there.
- The API is not exposed publicly: browsers reach it only through the web app. Its own
  cookie-authenticated routes outside Better Auth (`/api/admin/*`) still accept writes only from
  the web origin and only as JSON.
- A password reset ends every session of the account. Sign-out from all devices ends them on
  request.

### Client IP and rate limits

- Better Auth's limiter counts per client IP. The web app resolves the client IP from one
  configured trusted source (a header its edge proxy sets, or a number of trusted proxy hops in
  `X-Forwarded-For`) and sends exactly that address in its own header, `x-smart-bet-client-ip`.
  The API reads only that header (`advanced.ipAddress.ipAddressHeaders`), never
  `X-Forwarded-For`, so a proxy that appends to it cannot merge clients into one bucket. The
  client's own headers are never passed on.
- Web must be reachable only through the edge proxy. With `CLIENT_IP_HEADER`, that proxy must
  overwrite or strip the header on every request, so a client cannot set it; with
  `TRUSTED_PROXY_HOPS`, exactly that many proxies append to `X-Forwarded-For`. Next never appends
  to `X-Forwarded-For`: it only sets it, to the socket address, when the header is absent.
- Production (an unset `NODE_ENV` included) refuses to start without a source; outside
  production every request counts as one local client. The API trusts the address because only
  the web app reaches it.
- Sign-in and password-reset requests have their own limits; sign-up shares the sign-in setting.
  Other auth routes share Better Auth's general limit.

### Settings

- Lifetimes (session, reset link, invite), the shortest password and the rate limits are typed
  config values with defaults. The team set the v1 values; most are Better Auth's own defaults,
  and the invite lasts 7 days. The values live in `.env.example`, not here.
- An unset `NODE_ENV` counts as production, in the API and in web. Production requires an https
  web origin and a cookie-signing secret.
- These access settings are validated only by the processes that use them (the API and its
  operator commands); the worker starts without them.

### Mail

- Invite and reset emails go through a mail interface. Outside production a transport may print
  them, links included; nowhere else may a token appear in output. Without a transport, sending
  fails, and the API refuses to start with accounts on.
- That startup check reads the accounts flag from the environment. When flag values come from
  the database (ADR-004), it must be revisited, since the flag can then be turned on without a
  restart.
- For now mail is sent within the request (the amendment to ADR-003 section 6 above). With the
  real provider ([SMA-10](https://linear.app/smart-bet/issue/SMA-10)) it becomes a pg-boss job
  following claim → call → record. That job also closes a timing leak: today a reset request for
  an existing address takes longer, because it sends mail, than one for an unknown address.

### Audit

- Creating and using an invite write audit records in the same transaction as the change
  (ADR-003 section 9). The audit table rejects updates, deletes and truncation.

## Consequences

- Positive: Better Auth's own validation, hashing, sessions and limiter cover sign-up; an invite
  cannot be burned by a failed sign-up; no cross-site cookies or CORS; no public path to admin.
- Negative: the hooks depend on Better Auth internals (its transaction-bound adapter and hook
  order), so a Better Auth upgrade needs the integration tests to pass before it lands. Every
  deployment must configure a trusted client-IP source, reach web only through an edge proxy
  that sets that source as described above, and keep the API private. A role change needs a
  migration.
  Accounts cannot be switched on in production until a real mail transport exists
  ([SMA-10](https://linear.app/smart-bet/issue/SMA-10)): the only transport today prints mail
  and is refused in production.

## Enforcement

- Integration tests (`apps/api/src/access.int.test.ts`): sign-up without, with a used, expired or
  foreign invite fails; a failed sign-up leaves the invite unused; of two simultaneous sign-ups
  with one invite exactly one succeeds; every admin route answers 403 to a `user`; sign-in,
  sign-up and reset are rate-limited, per client even with an appended `X-Forwarded-For`; a reset
  ends old sessions; the operator commands work and refuse as described.
- Unit tests: the route-policy test (`apps/api/src/routes.test.ts`), the proxy's client-IP and
  path rules, and config validation.
- Reviewer judgment: in each hosting setup the API stays private, web is reachable only through
  the edge proxy, and that proxy sets the configured client-IP source as described in "Client IP
  and rate limits".
