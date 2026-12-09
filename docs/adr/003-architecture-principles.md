# ADR-003: Architecture principles

**Status:** Accepted, amended by [ADR-004](004-platform-code-and-flag-delivery.md),
[ADR-005](005-accounts-and-sessions.md), [ADR-006](006-access-expiry-and-entitlements.md),
[ADR-007](007-admin-app.md), [ADR-011](011-odds-collector-ingestion.md)
**Date:** 2026-12-06 (proposed 2026-12-05)
**Deciders:** Artsiom, Klim, Oleh (Smart Bet team)

## Context

The stack is set in [ADR-002](002-technology-stack.md). Hono and Next.js impose little structure,
and the code is written mostly by agents ([ADR-001](001-agentic-first-development.md)), which
copy whatever pattern they see first. The first modules set the precedent for everything after
them, so the basic rules must exist before the first line of product code.

This ADR is an overview: short, binding principles per area (binding while `Proposed` too — see
`docs/adr/TEMPLATE.md`). An area that needs detail gets its
own ADR later; until then, these principles govern it.

## Options Considered

- **Layered by technology** (`controllers/`, `services/`, `repositories/` across the whole app) —
  familiar, but every feature touches every folder and boundaries between business areas vanish.
- **NestJS-style DI containers** — structure through a framework; rejected with NestJS in ADR-002.
- **Microservices** — independent deploys, at the cost of network calls, distributed data and
  operations we do not need at this size.
- **Modular monolith with enforced module boundaries** — chosen: one deployable per role, business
  modules with public surfaces, boundaries checked by a tool.

## Decision

### 1. Shape of the System

- **Modular monolith.** Deployables: `apps/api` (HTTP), `apps/worker` (jobs and schedules),
  `apps/web` (Next.js). No microservices until a measured need appears; a split needs an ADR.
- **Business modules live in `packages/core/src/modules/<module>/`.** `apps/api` and
  `apps/worker` are thin composition roots: they wire config, the database and modules, and
  expose routes or job handlers. Apps never import each other.
- **Pure analytics live in `packages/analytics`:** metric formulas, settlement math, odds math,
  twins and corridor logic. No I/O, no database, no framework imports.
- **Shared contracts** (Zod schemas and types used by both server and web) live in
  `packages/contracts`.
- **One database, owned by the backend.** `apps/api` and `apps/worker` share it through
  `packages/core`. `apps/web` never touches the database or `packages/core`; it reaches data only
  through the API over HTTP (typed Hono client), including from server components.

### 2. Modules and Boundaries

- Backend code is organized **by business module** (e.g. `fixtures` — scheduled and finished
  matches, `odds`, `strategies`, `backtests`, `alerts`, `billing`, `assistant`), not by technical
  layer.
- Inside a module, four folders:
  - `domain/` — pure types and rules; imports nothing but `packages/analytics` and
    `packages/contracts`.
  - `application/` — use cases; imports `domain/` and the repository *interfaces* it declares.
  - `infrastructure/` — repositories (Prisma, TypedSQL), provider adapters, external clients; implements
    the interfaces `application/` declares.
  - `http/` — Hono sub-app of the module: validate, call one use case, map the result.
  Dependency direction: `http` → `application` → `domain`; `infrastructure` → `application`
  interfaces and `domain`. `domain` never imports the other three.
- **Route handlers are thin:** validate, call one use case, map the result. No business rules,
  no SQL in handlers.
- **A module uses another module only through its public `index.ts`.** No deep imports into
  another module's internals.
- **No circular dependencies** between modules or packages.
- Enforced by dependency-cruiser in CI. The PR that creates `packages/core` must add the
  dependency-cruiser config and its CI step; that is an acceptance criterion of that issue.

### 3. Data

- **The Prisma schema is the source of truth** for tables; every schema change is a Prisma
  Migrate migration, generated and reviewed. Migrations are forward-only and safe to run while
  the old code is still serving (expand → migrate → contract).
- **All timestamps are UTC** (`timestamptz`). Local time exists only in the UI.
- **Time-series data is append-only.** Odds snapshots are never updated in place; a correction is
  a new row. This keeps every past state reproducible.
- **Every external record keeps its source:** provider, external ID, time received. Our IDs are
  internal; provider IDs are mapped, never used as primary keys.
- **Odds are exact decimals:** `numeric(9,4)` in PostgreSQL, never `float` or `real`. Up to four
  decimal places are kept as the provider sent them, and the UI shows them without truncation
  (at least two decimals, trailing zeros beyond that dropped). Prefix filters and exact twins
  depend on exact values.
- **Arithmetic on odds, stakes, profit and rates never uses JS `number`.** Values cross the API as
  strings and are computed with `decimal.js` (ADR-002). Rounding happens only for display, by
  rules defined once in `packages/analytics` (e.g. ROI to two decimals).

### 4. Analytics Correctness

- **Statistics and backtest logic are pure functions** in `domain`: data in, numbers out, no I/O.
  They are unit-tested with small fixtures whose expected values are computed by hand.
- **Every analytical query is "as of" a moment.** Functions that feed filters and backtests take
  an explicit `asOf` time. A record is visible as of `asOf` only if **we received it strictly
  before `asOf`** (`receivedAt < asOf`) — the provider's own event time does not count. A
  correction is a new record with its own `receivedAt`, so a backtest sees the data as it was
  known then, not as it was later fixed. This makes look-ahead bias a type and test concern, not a
  review hope.
- **One implementation per metric.** Every metric defined in `docs/GLOSSARY.md` is implemented once,
  in `packages/analytics`. UI, API, alerts and AI all call it; none re-implements it.
- Results carry their sample size (see GLOSSARY "Sample size"); consumers cannot get a rate
  without it.

### 5. API Conventions

- **Validate at the edge, trust inside.** Every request is parsed with a Zod schema; code behind
  the handler receives typed, valid data. The same schemas produce the OpenAPI spec.
- **One error shape** for all endpoints (code, message, optional details). No stack traces or
  internal messages in responses.
- **List endpoints are paginated** (cursor-based) from the start.
- Internal frontends use the typed Hono client; anything external uses the OpenAPI contract.
  Breaking changes to an external contract need a new version.
- Each module exposes its own Hono sub-app and exports its client type separately, so RPC type
  inference stays fast as the API grows.

### 6. Background Work

- Anything slow, scheduled or retried runs as a pg-boss job in the worker, never inside an HTTP
  request.
- **Every job is idempotent:** running it twice gives the same result as once. Uniqueness is
  enforced by the database (unique keys, `ON CONFLICT`), not by hoping a job runs once.
- **External side effects** (sending an alert, calling a provider, charging a payment) use
  claim → call → record: claim the work in the database, call outside any transaction, record the
  outcome, and have a recovery path for claims that never finished.

### 7. External Data Providers

- Each provider sits behind an **adapter** that converts its payloads into our domain types.
  Nothing outside the adapter knows the provider's format.
- Provider payloads are validated; invalid data is rejected and logged, never silently stored.
- Ingestion is resumable and tolerates duplicates, gaps and late corrections.

### 8. AI Assistant

- **The model never sees the database directly.** It calls typed tools that run our own use cases
  (the same as the API) and returns their results.
- **Numbers in AI answers come from tool results only.** The assistant is instructed and tested
  to refuse to invent statistics and to never promise outcomes.
- AI runs server-side only. Each request has a per-user rate limit and a token budget; usage and
  cost are recorded.
- Prompts and tool definitions live in code, are versioned, and have evaluation tests.

### 9. Users, Access and Billing

- **Authorization is checked on the server** for every request; the UI hiding a button is not a
  check.
- **Feature access by plan is decided in one place** (an entitlements module), not by scattered
  `if (plan === …)` checks.
- **Roles grant permissions; code checks permissions.** v1 roles are `user` and `admin`. Code asks
  for a permission (e.g. `users.invite`, `feedback.read`), never for a role name. The
  role-to-permission map lives in one place in the access module, so a new role is one change.
- **Deny by default.** Every admin route declares the permission it needs; a route without one
  fails a test. An integration test calls every admin route as `user` and expects 403.
- **Audit log for admin actions.** Every admin action and every change of a user's access writes
  an audit record (actor, time, action, target, before and after) in the same transaction as the
  action. The audit table is append-only and readable in the admin area. Per-record permissions
  and roles edited in the UI are out of scope until a real need appears.

### 10. Frontend

- **Organized by feature**, mirroring backend modules. A feature does not import another feature;
  shared code moves down into a shared layer, and pages compose features.
- **Server components by default;** client components only for interactivity. Secrets and server
  logic never reach the client bundle.
- **Design system first:** UI is built from shared components in `packages/ui` (shadcn/ui
  components and design tokens), not hardcoded colors and sizes in features.
- **Russian-first, translatable.** User-facing strings go through the i18n layer from day one,
  even with one language.
- Every number shown with a rate also shows its sample size (see section 4) and the `asOf` time it
  was computed for.

### 11. Testing

- Domain logic: unit tests (Vitest). Modules: integration tests against a real PostgreSQL in
  Docker, not mocks of the database. Critical user paths: a small number of Playwright tests.
- Tests are deterministic: fixed clock, fixed data, no network to real providers.
- A bug fix starts with a test that fails without the fix.

### 12. Configuration, Security, Observability

- **Configuration comes from environment variables, validated by a Zod schema at startup;** the
  process refuses to start with invalid config. `.env.example` lists every variable.
- Secrets are never committed, logged or sent to the client.
- **Structured JSON logs** with a request or job correlation ID. No personal data or secrets in
  logs. They are for debugging and expire; the audit log (section 9) is the long-lived business
  record and may hold user IDs. Retention of both follows the hosting and legal decision.
- **Feature flags** gate the changes listed in `AGENTS.md` "Safe Delivery"; a flag is removed
  once the feature is fully launched.

## Consequences

- Positive: agents get one obvious place for each kind of code; analytics correctness is built
  into function signatures; the system stays small to run while modules stay separable.
- Negative: more structure than a small app strictly needs on day one; some principles (as-of
  queries, claim → call → record) take effort to follow and to review.

## Enforcement

- **Automated:** dependency-cruiser in CI (from the PR that creates `packages/core`): app and
  module layering, public-surface-only imports, `packages/analytics` free of I/O imports, web not
  importing `packages/core`, no cycles, frontend features not importing each other.
- **Review step:** `linear-dev-flow` requires the `analytics-reviewer` subagent for changes to
  `packages/analytics`, ingestion or AI tools, and the PR template records it; `adr-validator`
  checks a diff against this ADR on request.
- **Reviewer judgment (no checker yet):** config validation at startup, Zod validation on every
  route, idempotent jobs, claim → call → record. Each gets a checker when a cheap one exists.

## Detailed ADRs to Follow

Each will refine one section above: data model and time series, ingestion and providers, AI
assistant, auth and billing, frontend architecture, hosting and deployment, observability.
