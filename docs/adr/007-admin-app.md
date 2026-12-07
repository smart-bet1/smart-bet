# ADR-007: A separate admin app on its own origin

**Status:** Accepted
**Date:** 2026-12-07
**Deciders:** Artsiom, Klim, Oleh (Smart Bet team)

Amends:

- [ADR-003](003-architecture-principles.md) section 1 "Shape of the System" (a fourth deployable
  and the package `packages/web-platform`) and "Enforcement";
- [ADR-004](004-platform-code-and-flag-delivery.md) section 2 "Platform code" (who reads
  `process.env`), section 3 "Feature flags end to end" (who reads `GET /flags`) and
  "Enforcement";
- [ADR-005](005-accounts-and-sessions.md) sections "Sessions and the web app", "Client IP and
  rate limits", "Settings", "Consequences" and "Enforcement";
- [ADR-006](006-access-expiry-and-entitlements.md) section "The entitlements module" (the bullet
  on ADR-005's write rule).

It changes no other section of them and no tool choice in [ADR-002](002-technology-stack.md).
Where they disagree, this ADR wins.

## Context

The closed beta needs admin screens: users and access
([SMA-42](https://linear.app/smart-bet/issue/SMA-42)), the audit log
([SMA-70](https://linear.app/smart-bet/issue/SMA-70)), the feedback inbox
([SMA-71](https://linear.app/smart-bet/issue/SMA-71)), data health
([SMA-50](https://linear.app/smart-bet/issue/SMA-50)) and activity
([SMA-43](https://linear.app/smart-bet/issue/SMA-43)). ADR-003 names three deployables and says
nothing about where an admin UI lives. ADR-005 and ADR-006 let cookie-authenticated writes,
`/api/admin/*` included, come only from the web origin. The team wants admin releases independent
of the user-facing app, and an admin surface that the public internet cannot reach at all.

## Options Considered

1. **An `/admin` route group inside `apps/web`.** Least code: one deploy, one session. But every
   admin change ships with the user-facing app, the admin pages live on the public origin, and a
   network restriction can only cover a path, not a host.
2. **A separate Next.js app, `apps/admin`, on its own origin.** Its own deploy and its own host,
   which the edge can restrict as a whole. Costs one more process (about 120–180 MB of memory,
   measured on a production `next start` of web), a second sign-in, and a package of code shared
   by both frontends.
3. **A third-party admin tool** that reads the database directly. Breaks ADR-003 section 1 (only
   the backend touches the database) and section 9 (permissions and audit in our code).

Option 2 is chosen.

## Decision

### Shape

- **`apps/admin` is a fourth deployable** (amends ADR-003 section 1): a Next.js app on the stack
  of `apps/web`, serving only admin screens. It runs on its own host (e.g. an `admin.` subdomain)
  as its own process, and is built and deployed independently of web. How it is hosted follows
  the hosting decision ([SMA-10](https://linear.app/smart-bet/issue/SMA-10)).
- Everything ADR-003 section 1 and ADR-005's amendment of it say of `apps/web` applies to
  `apps/admin` too: it never touches the database or `packages/core` (type-only imports of the
  RPC client types excepted), it reaches data only through the API, and it proxies `/api/auth/*`
  and reads the session with a plain `fetch` to `get-session`. Apps never import each other.
- ADR-003 section 10 applies to `apps/admin` unchanged: organized by feature, features
  independent, server components by default, components from `packages/ui`, strings through the
  i18n layer.
- **Code both frontends need lives in a workspace package, `packages/web-platform`:** the API
  client and request headers, client-IP resolution, the `/api/auth/*` proxy and the session
  reader. It holds no feature code and never reads `process.env`: each app passes it typed
  settings from its own config. It follows the rules of the apps that import it (no
  `packages/core` except type-only imports, no database). What only one app needs stays in that
  app; for example the entitlements check and `requireActiveAccount()` stay in web.
- `apps/admin/src/config.ts` is the only place in admin that reads `process.env`, validated with
  Zod at startup, like `apps/web/src/config.ts` (amends ADR-004 section 2). The
  `NEXT_RUNTIME` check in `instrumentation.ts` is the same exception as in web.
- Admin reads flag values from `GET /flags` like web, with the same caching and the same rule
  that a failed call means every flag is off (amends ADR-004 section 3). It sees only the flags
  marked visible to web (that is, to both frontends), so a flag that gates an admin page must be
  marked visible to web. ADR-004's rule for a page behind a flag that is off (it renders "not
  found", its navigation entry is hidden) applies to admin pages, after the admin check below.
  The server still enforces every flag.

### Sessions

Amends ADR-005 "Sessions and the web app":

- Each frontend serves `/api/auth/*` on its own origin and forwards it to the API. Sessions are
  host-only cookies, so a session on the web origin is not a session on the admin origin: an
  admin signs in on each separately. Hosts, not ports, separate cookies, so locally admin runs
  on `http://127.0.0.1:3002` while web stays on `http://localhost:3000`.
- Better Auth trusts two origins for cookie-carrying writes: the web origin and the admin origin.
  Its base URL stays the web origin, so invite and password-reset links lead to web. The admin
  app has no sign-up or reset pages.
- **Admin access is a permission.** The access module's map gives `admin.access` to the `admin`
  role only. Every admin page render (each page, not only a shared layout) asks the API
  (`GET /api/admin/me`, permission `admin.access`) and renders nothing else until it gets a 200:
  - 401 (no session): the sign-in page;
  - 403 (not an admin): admin ends that session and shows the sign-in page with a refusal;
  - anything else, a network error included: the sign-in page with an "unavailable" notice.

  The sign-in page itself is outside this check. The page check is for the
  user only: every `/api/admin/*` route still checks its own permission (ADR-003 section 9).
- **Only the admin server calls `/api/admin/*`.** Admin calls them from its server (server
  components and server actions), passing on the browser's `Origin` unchanged, as web does for
  its own routes. Web neither forwards nor calls `/api/admin/*`.
- The API does not bind a session to the origin it was created on: an admin's session from
  either origin is a valid admin session. Separate sign-ins come from separate cookie jars, not
  from the API, so they are no security boundary.
- **Writes are bound to an origin** (amends ADR-006 "The entitlements module", which restated
  ADR-005's rule for `/api/admin/*` and `/api/me/*`). Cookie-authenticated writes outside Better
  Auth accept, as JSON only:
  - `/api/admin/*`: only the admin origin;
  - every other such route (e.g. `/api/feedback`, `/api/me/*`): only the web origin.

  An admin write sent with the web origin answers 403, and so does a web write sent with the
  admin origin. Reads carry no `Origin` and are not bound to one; they are reached only through
  the admin server and the API's private network.

### Network and client IP

Amends ADR-005 "Client IP and rate limits":

- The API is reached only by web and admin, and trusts `x-smart-bet-client-ip` from both. Admin
  resolves the client IP with the same code and takes the same variables (`CLIENT_IP_HEADER` or
  `TRUSTED_PROXY_HOPS`), set for its own edge proxy, which has the same duties as web's.
- The admin origin is reachable only through its edge proxy, which also restricts who can reach
  it at all (VPN, IP allowlist or basic auth). Which one is decided with hosting
  ([SMA-10](https://linear.app/smart-bet/issue/SMA-10)). It is a second layer, never a
  replacement for the permission checks.

### Settings

Amends ADR-005 "Settings":

- The access settings take `ADMIN_ORIGIN` next to `WEB_ORIGIN`, so the API and its operator
  commands read it. Production requires it, requires https, and refuses it when its host equals
  the host of `WEB_ORIGIN`: one host would merge the two cookie jars and cancel the origin
  binding. An unset `NODE_ENV` counts as production in admin too. `ADMIN_ORIGIN` names the
  admin host before admin is first deployed; nothing else in the API depends on admin running.
- Locally, `ADMIN_ORIGIN` defaults to `http://127.0.0.1:3002`, and `pnpm dev` starts admin with
  the others.

## Consequences

- Positive: admin changes ship without touching the user-facing app, and back; the admin host
  can be closed to the public as a whole. A page on the web origin cannot make an admin's browser
  perform admin writes. A stolen `user` session is stopped by the permission checks; a stolen
  admin session, from either origin, only by the edge restriction. The origin binding stops
  neither.
- Negative: one more process to run, monitor and pay for; admins sign in twice; the session and
  proxy code moves into a shared package, and a change there ships to both apps. A second trusted
  origin is one more value to get right in every environment. ADR-005's "no public path to
  admin" now means an edge-restricted path to a separate host.

## Enforcement

Amends ADR-003, ADR-004 and ADR-005 "Enforcement". The PR that creates `apps/admin` adds:

- **Dependency-cruiser:** `web-not-importing-core` and `frontend-not-importing-db` cover
  `apps/admin` and `packages/web-platform`; `web-features-independent` covers
  `apps/admin/src/features/`; `playwright-only-in-e2e` allows `apps/admin/e2e` and
  `apps/admin/playwright.config.ts`. Each gets a case in `scripts/boundaries.test.ts`.
  `apps-not-importing-apps` and `packages-not-importing-apps` already cover both.
- **Biome and checkers:** `noProcessEnv` is off only in the three config locations
  (`packages/core/src/platform/config/`, `apps/web/src/config.ts`, `apps/admin/src/config.ts`),
  tool configuration files and `scripts/`. The no-hard-coded-UI-text plugin and
  `scripts/check-colors.mjs` scan `apps/admin/src` too, each with a test case like the existing
  ones for `apps/web`.
- **CI:** builds and tests `apps/admin`; the e2e job and the root `test:e2e` run admin's
  Playwright tests too and upload their report.
- **Tests:**
  - Integration (API): an admin's session gets 200 from `GET /api/admin/me` and a `user`'s 403;
    every `/api/admin/*` write answers 403 with the web origin; every other cookie-authenticated
    write route (e.g. `/api/feedback`, `/api/me/*`) answers 403 with the admin origin.
  - Unit (admin): every admin page, enumerated from the app's routes, runs the admin check; each
    outcome above (200, 401, 403, other) renders as described.
  - Playwright (admin): the sign-in page renders, and a gated page without a session shows it.
  - Unit (config): production refuses a missing, plain-http or same-host `ADMIN_ORIGIN`.
- **Reviewer judgment:** web never calls `/api/admin/*`; `packages/web-platform` holds no
  feature code; the Library Rules written for web (`agentRules: false`, the client-IP header,
  Next.js instrumentation) are widened to admin; in each hosting setup the admin origin
  is restricted at the edge and that edge proxy sets the configured client-IP source.
