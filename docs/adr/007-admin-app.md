# ADR-007: A separate admin app on its own origin

**Status:** Proposed
**Date:** 2026-12-07
**Deciders:** Artsiom, Klim, Oleh (Smart Bet team)

Amends [ADR-003](003-architecture-principles.md) section 1 "Shape of the System", section 10
"Frontend" and "Enforcement"; amends [ADR-004](004-platform-code-and-flag-delivery.md) section 2
"Platform code" (who reads `process.env`) and section 3 "Feature flags end to end" (who reads
`GET /flags`); amends [ADR-005](005-accounts-and-sessions.md) sections "Sessions and the web
app", "Client IP and rate limits" and "Enforcement". It changes no other section of them and no
tool choice in [ADR-002](002-technology-stack.md). Where they disagree, this ADR wins.

## Context

The closed beta needs admin screens: users and access
([SMA-42](https://linear.app/smart-bet/issue/SMA-42)), the audit log
([SMA-70](https://linear.app/smart-bet/issue/SMA-70)), the feedback inbox
([SMA-71](https://linear.app/smart-bet/issue/SMA-71)), data health
([SMA-50](https://linear.app/smart-bet/issue/SMA-50)) and activity
([SMA-43](https://linear.app/smart-bet/issue/SMA-43)). ADR-003 names three deployables and says
nothing about where an admin UI lives. ADR-005 lets cookie-authenticated `/api/admin/*` writes
come only from the web origin. The team wants admin releases independent of the user-facing app,
and an admin surface that the public internet cannot reach at all.

## Options Considered

1. **An `/admin` route group inside `apps/web`.** Least code: one deploy, one session. But every
   admin change ships with the user-facing app, the admin pages live on the public origin, and a
   network restriction can only cover a path, not a host.
2. **A separate Next.js app, `apps/admin`, on its own origin.** Its own deploy and its own host,
   which the edge can restrict as a whole. Costs one more container (about 120–180 MB of memory,
   measured on a production `next start` of web), a second sign-in, and shared code for both
   frontends.
3. **A third-party admin tool** that reads the database directly. Breaks ADR-003 section 1 (only
   the backend touches the database) and section 9 (permissions and audit in our code).

Option 2 is chosen.

## Decision

### Shape

- **`apps/admin` is a fourth deployable** (amends ADR-003 section 1): a Next.js app on the stack
  of `apps/web`, serving only admin screens. It runs on its own origin (a separate host, e.g. an
  `admin.` subdomain), in its own container, and is built and deployed independently of web.
- Everything ADR-003 section 1 says of `apps/web` applies to `apps/admin` too: it never touches
  the database or `packages/core` (type-only imports of the RPC client types excepted), and it
  reaches data only through the API over HTTP. Apps never import each other.
- ADR-003 section 10 applies to `apps/admin` as written: organized by feature, features
  independent, server components by default, components from `packages/ui`, strings through the
  i18n layer.
- **Code both frontends need lives in a workspace package, `packages/web-platform`:** the API
  client, client-IP resolution, the `/api/auth/*` proxy and the session reader. It follows the
  rules of the apps that import it (no `packages/core` except type-only imports) and holds no
  feature code. Code only one app needs stays in that app.
- `apps/admin/src/config.ts` is the only place in admin that reads `process.env`, validated with
  Zod at startup, like `apps/web/src/config.ts` (amends ADR-004 section 2).
- Admin reads flag values from `GET /flags` like web, with the same caching and the same rule
  that a failed call means every flag is off (amends ADR-004 section 3). It sees only the flags
  marked visible to web; the server still enforces every flag.

### Sessions

Amends ADR-005 "Sessions and the web app":

- Each frontend serves `/api/auth/*` on its own origin and forwards it to the API. Sessions are
  host-only cookies, so a session on the web origin is not a session on the admin origin: an
  admin signs in on each separately.
- Better Auth trusts two origins for cookie-carrying writes: the web origin and the admin origin.
  Its base URL stays the web origin, so invite and password-reset links lead to web. The admin
  app has no sign-up or reset pages.
- Admin shows nothing to an account without the permission `admin.access` (admin role only).
  Its layout asks the API (`GET /api/admin/me`, permission `admin.access`) on every request; on
  a 401 or 403 it ends that session and shows the sign-in page with a refusal. The UI check is
  for the user only; every `/api/admin/*` route still checks its own permission (ADR-003
  section 9).
- **Writes are bound to an origin.** Cookie-authenticated `/api/admin/*` routes accept writes
  only from the admin origin; the other cookie-authenticated routes outside Better Auth (e.g.
  `/api/feedback`, `/api/me/*`) only from the web origin. Both only as JSON. An admin route
  called from the web origin answers 403.

### Network and client IP

Amends ADR-005 "Client IP and rate limits":

- The API is reached only by web and admin, and trusts `x-smart-bet-client-ip` from both. Admin
  resolves the client IP with the same code and the same configuration choices as web
  (`CLIENT_IP_HEADER` or `TRUSTED_PROXY_HOPS`), and its edge proxy has the same duties.
- The admin origin is reachable only through its edge proxy, which also restricts who can reach
  it at all (VPN, IP allowlist or basic auth). Which one is decided with hosting
  ([SMA-10](https://linear.app/smart-bet/issue/SMA-10)). It is a second layer, never a
  replacement for the permission checks.

### Settings

- The API takes `ADMIN_ORIGIN` next to `WEB_ORIGIN`; production requires it and requires https,
  like the web origin. Locally, admin runs on `http://localhost:3002` and `pnpm dev` starts it
  with the others.

## Consequences

- Positive: admin changes ship without touching the user-facing app, and back; the admin host
  can be closed to the public as a whole; a compromised user session on web cannot reach admin
  writes, since they need the admin origin.
- Negative: one more container to run, monitor and pay for; admins sign in twice; the session
  and proxy code must move into a shared package, and a change there ships to both apps. A
  second trusted origin is one more value to get right in every environment.

## Enforcement

Amends ADR-003 and ADR-005 "Enforcement":

- **Automated:** dependency-cruiser applies the web rules to admin (no `packages/core` except
  type-only, features independent, apps not importing apps) and to `packages/web-platform`;
  CI builds and tests `apps/admin`.
- **Tests:** an admin signs in on the admin origin and a `user` is refused; every `/api/admin/*`
  write answers 403 when its `Origin` is the web origin; web's routes refuse the admin origin;
  config validation refuses a missing or plain-http `ADMIN_ORIGIN` in production.
- **Reviewer judgment:** in each hosting setup the admin origin is restricted at the edge and
  that edge proxy sets the configured client-IP source.
