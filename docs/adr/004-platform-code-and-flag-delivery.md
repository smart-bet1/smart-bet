# ADR-004: Platform code, value libraries in domain, and flag delivery

**Status:** Accepted, amended by [ADR-007](007-admin-app.md)
**Date:** 2026-12-07
**Deciders:** Artsiom, Klim, Oleh (Smart Bet team)

Amends [ADR-003](003-architecture-principles.md) sections 1 "Shape of the System",
2 "Modules and Boundaries", 12 "Configuration, Security, Observability" and "Enforcement", and
adds to sections 5 "API Conventions", 6 "Background Work" and 10 "Frontend". Amends the "Feature
flags" row of [ADR-002](002-technology-stack.md) ("Decision", "Backend") without changing the tool
choice, and its "Enforcement" rule that a different tool "needs a superseding ADR": an amending
ADR is enough ([TEMPLATE](TEMPLATE.md), "Status and lifecycle"). Where they disagree, this ADR
wins.

## Context

Planning the config and flags work
([SMA-27](https://linear.app/smart-bet/issue/SMA-27)) exposed three gaps in ADR-003:

1. **`domain/` cannot do exact arithmetic.** ADR-003 lets `domain/` import only
   `packages/analytics` and `packages/contracts`, so it cannot use `decimal.js`. Yet ADR-003 also
   puts statistics and backtest logic in `domain` and forbids JS `number` for odds. A domain rule
   such as "odds at least 1.50" would have to be routed through `packages/analytics` even when it
   is not a metric. The intent of the rule was "no I/O, no framework, no database", not "no
   libraries".
2. **Cross-cutting backend code has no home.** ADR-003 knows business modules only. Config,
   feature flags, the database client and the logger are used by every module and by both
   composition roots, but belong to none of them.
3. **The web app cannot learn flag values.** ADR-002 says flag values come from env and a
   database table, toggled in the admin area. `apps/web` never touches the database or
   `packages/core`. A previous codebase the team worked on solved this by giving each frontend its
   own copy of every flag env var; the copies drifted, and frontends showed actions the API then
   refused.

## Options Considered

**Value libraries in `domain/`**

1. Keep the ban; every decimal operation goes through `packages/analytics`. Turns `analytics`
   into a wrapper around `decimal.js` and blurs what a metric is.
2. **Allow a short list of pure value libraries in `domain/`.** Keeps the intent (no I/O) with
   one list to review.
3. Allow any library in `domain/`. Nothing stops a framework or a client from leaking in.

**Cross-cutting backend code**

1. Each app owns its config, database client and logger. Duplicated between `api` and `worker`,
   and modules cannot reach them without importing an app.
2. Make each concern a business module under `modules/`. They have no domain, and modules would
   depend on "modules" that are not business code.
3. **A `platform/` folder in `packages/core`, beside `modules/`.**

**Flag values in the web app**

1. Web reads its own copies of the flag env vars. Two places to set per deploy; they drift.
2. Web reads the flags table directly. Breaks the rule that web never touches the database.
3. **The API serves flag values to web.** One source of truth; web already reads all data
   through the API.

## Decision

### 1. Value libraries in `domain/`

- **`domain/` imports only** its own module's `domain/`, `packages/analytics`,
  `packages/contracts`, and the pure value libraries `decimal.js` and `zod`. A pure value library
  does no I/O, holds no process state and needs no framework. Adding one to this list needs a new
  or amending ADR.
- Everything else stays forbidden in `domain/`: I/O, the database, frameworks, Node built-ins,
  `platform/`, and other modules, including their public `index.ts`.
- Unchanged: each metric is implemented once in `packages/analytics`, and display rounding rules
  live there (ADR-003 sections 3 and 4). `domain/` uses `decimal.js` for its own rules, not to
  re-implement a metric.

### 2. Platform code in `packages/core/src/platform/`

- **Cross-cutting backend infrastructure lives in `packages/core/src/platform/<concern>/`:**
  config, feature flags, the database client, the logger, and later concerns of the same kind.
  Each concern has a public `index.ts`; nothing outside the concern imports its internals.
  Concerns may import each other's `index.ts`, without cycles.
- `platform/` holds no business rules and never imports `modules/`; it may import
  `packages/contracts`. Modules (except their `domain/`) and the composition roots (`apps/api`,
  `apps/worker`) may import `platform/`.
- `domain/` receives settings as parameters: a domain function that needs the small-sample
  threshold takes it as an argument; `application/` reads it from config.
- The composition roots create the database client and inject it; inside a module only
  `infrastructure/` uses it, as ADR-003 section 2 already requires for Prisma and SQL.
- **Only the config concern reads `process.env`:** `packages/core/src/platform/config/` on the
  backend and `apps/web/src/config.ts` in web. Each validates with Zod at startup (ADR-003 section
  12); everything else receives typed values. Tool configuration files (`next.config.ts`,
  `vitest.config.ts` and the like) are exempt.

### 3. Feature flags end to end

- **One flag list**, typed, in `packages/contracts`. Each flag has a name, whether web may see it,
  and the Linear issue that will remove it. A flag with no value set is off. Removing a flag means
  deleting its entry; the compiler then finds every remaining use.
- **Only the backend resolves flag values**, in `platform/flags`. Env values are parsed by
  `platform/config`, which builds the schema for the `FLAG_<NAME>=true|false` variables from the
  flag list (the name in upper snake case: `newBacktestEngine` is `FLAG_NEW_BACKTEST_ENGINE`); an
  invalid value stops startup. `platform/flags` takes these typed values and, once the admin area
  exists (ADR-002), the database table, which wins over env; it caches database values for at most
  30 seconds. `platform/flags` only reads and resolves.
  The admin toggle is a use case in a business module that writes the flag value and its audit
  record in one transaction (ADR-003 section 9).
- **The server always enforces a flag.** A flag that gates a feature: a middleware from
  `platform/flags`, applied in the module's `http/`, checks the flag on every request and answers
  404 with the standard error shape (ADR-003 section 5) while it is off; its jobs check the flag
  when they start and do nothing while it is off. A flag that switches behaviour (a new
  calculation, a new provider): `application/` or the composition root reads it and selects the
  implementation; `domain/` receives the choice as a parameter. Hiding something in the UI is
  never the only guard.
- **Web gets flag values from the API.** `apps/api` mounts a public, unauthenticated `GET /flags`
  that returns only the flags marked visible to web; its response schema lives in
  `packages/contracts` next to the flag list. Those values reach the browser anyway, so
  they are not secret. The route lives in the api composition root and only calls
  `platform/flags`. The server side of `apps/web` reads it and caches it for at most 30 seconds;
  if the call fails, web treats every flag as off. Web has no flag env vars of its own. A flag that
  gates a web page must be visible to web. A page behind a flag that is off renders "not found";
  its navigation entry is not shown.
- Flags are on/off only. Per-user or percentage rollout is out of scope until needed; the
  interface stays compatible with OpenFeature (ADR-002) so call sites do not change when it comes.

## Consequences

- Positive: domain rules on odds use exact arithmetic directly. Config, flags, database and logging
  get one obvious place before their first code lands. A flag has one value for API, worker and
  web, so the UI cannot offer what the API refuses. Dead flags are visible through their owning
  issue.
- Negative: web pages behind a flag depend on one more API call (cached). A database flag change
  reaches every process within a minute (an env change needs a restart); until then web may still
  show or hide a page by the old value, and the API answers by its own. `platform/` can attract
  business logic if reviews do not stop it.

## Enforcement

- **Automated, added by the PR that creates `platform/`:** dependency-cruiser rules for the
  `domain/` allowlist, `platform/` not importing `modules/`, `domain/` not importing `platform/`,
  and public-surface-only imports of `platform/` concerns, each with a case in
  `scripts/boundaries.test.ts`; Biome `noProcessEnv` everywhere except the two config locations,
  tool configuration files and `scripts/`; the same PR moves the existing `process.env` reads in
  the api and worker entry points into config.
- **Reviewer judgment:** no business rules in `platform/`; every flag has a server-side check and
  an owning issue.
- Until that PR merges, the current dependency-cruiser rule and its test still reject `decimal.js`
  in `domain/`; no `domain/` code exists yet.
