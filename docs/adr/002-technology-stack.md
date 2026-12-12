# ADR-002: Technology stack

**Status:** Accepted, amended by [ADR-004](004-platform-code-and-flag-delivery.md),
[ADR-011](011-odds-collector-ingestion.md), [ADR-012](012-date-picker.md);
[ADR-009](009-email-provider.md) records the email provider that "Not Decided Here" left open
**Date:** 2026-12-06 (proposed 2026-12-05)
**Deciders:** Artsiom, Klim, Oleh (Smart Bet team)

## Context

Smart Bet ([product/vision.md](../product/vision.md)) needs:

- large time series of bookmaker odds and match results, queried by odds ranges and time windows;
- heavy aggregate queries for twins, corridors, trends and backtests;
- background work: data ingestion, signal detection, alert delivery;
- a Telegram bot, and later other notification channels;
- an AI assistant that calls tools over our own data and streams answers;
- a data-dense web UI (tables, charts) plus a public, indexable landing page;
- a codebase written mostly by AI agents ([ADR-001](001-agentic-first-development.md)), so
  type safety, explicit contracts and mainstream, well-documented tools matter more than usual.

The language is fixed: TypeScript on Node.js, pnpm workspaces.

## Options Considered

| Layer | Options | Outcome |
|---|---|---|
| API framework | Hono, NestJS, Fastify, Express | **Hono** — end-to-end types from Zod schemas, thin handlers, Web-standard runtime. NestJS gives structure out of the box but adds decorators, DI and boilerplate; we enforce structure ourselves instead (see Consequences). |
| Web | Next.js; Vite SPA (TanStack Router) + separate landing | **Next.js** — one app for SEO landing and the logged-in product |
| Database | PostgreSQL, PostgreSQL + TimescaleDB, ClickHouse | **PostgreSQL** — one datastore. Ten years of matches with opening and closing odds fit in tens of GB; time-partitioned tables are enough for odds snapshots. TimescaleDB stays optional: adopted later by its own decision if measured query load needs it and the chosen hosting supports it. ClickHouse is revisited only if analytics outgrow Postgres. |
| ORM / SQL | Drizzle, Prisma, Kysely | **Prisma ORM** — mature and widely known, a declarative schema with Prisma Migrate, good fit for CRUD-heavy parts (admin, users, saved strategies). Analytical queries use TypedSQL (typed `.sql` files) or `$queryRaw`. Drizzle (pre-1.0) and Kysely were rejected for maturity and ecosystem. |
| Jobs | pg-boss, BullMQ + Redis, Trigger.dev / Inngest | **pg-boss** — queue in Postgres, no extra infrastructure, transactional enqueue |
| Auth | Better Auth, Auth.js, Lucia-style custom, hosted (Clerk) | **Better Auth** — self-hosted, TypeScript-first, has a Prisma adapter |
| AI | Vercel AI SDK, provider SDKs directly, LangChain | **Vercel AI SDK** with Anthropic Claude — tool calling, streaming, provider-agnostic |
| Lint / format | Biome, ESLint + Prettier | **Biome** — one fast tool |

Turborepo, Tailwind CSS, shadcn/ui, TanStack Query and Table, grammY, Vitest, Playwright,
Lefthook and dependency-cruiser are uncontested defaults for this stack; they were not compared
in depth. decimal.js is what Prisma 7's `Decimal` type is built on, and it stays usable when
Prisma 8 returns `numeric` columns as strings; big.js is smaller but lacks some math, and
Dinero.js models currency amounts, which v1 does not handle.

## Decision

### Runtime and Repository

| Concern | Choice | Version line* |
|---|---|---|
| Runtime | Node.js LTS | 24 (`.nvmrc`) |
| Language | TypeScript, `strict` | 7.x |
| Package manager | pnpm workspaces | 12.x |
| Monorepo tasks | Turborepo | 2.x |

### Backend

| Concern | Choice | Version line* |
|---|---|---|
| HTTP API | Hono on `@hono/node-server` | hono 4.x |
| Validation and contracts | Zod; `@hono/zod-openapi` generates the OpenAPI spec | zod 4.x |
| API client | Hono RPC client (`hc`) for internal frontends; OpenAPI for anything external | — |
| Database | PostgreSQL; TimescaleDB extension optional, not used in v1 | PG 17+ |
| ORM and migrations | Prisma ORM + Prisma Migrate, `@prisma/adapter-pg` driver adapter | prisma 7.x |
| Decimal arithmetic (odds, stakes, profit, rates) | decimal.js, in backend and frontend | 10.x |
| Background jobs and schedules | pg-boss | 12.x |
| Auth | Better Auth | 1.x |
| Rate limiting | Better Auth built-in `rateLimit` (database storage) on auth routes; a general API limiter is chosen when one is needed | — |
| Logging | pino, structured JSON, redaction of secrets and personal data | 10.x |
| Feature flags | In-house flags module: typed flag list, values from env and a database table, toggled in the admin area; interface kept compatible with OpenFeature | — |
| Telegram | grammY | 1.x |
| AI | Vercel AI SDK (`ai`) + `@ai-sdk/anthropic`; Claude models | ai 7.x |

### Frontend

| Concern | Choice | Version line* |
|---|---|---|
| Framework | Next.js App Router, React | next 16.x, react 19.x |
| Styling and components | Tailwind CSS + shadcn/ui | tailwind 4.x |
| Server state | TanStack Query | 5.x |
| Tables | TanStack Table | 9.x |
| Charts | Recharts, through the shadcn/ui Chart component | 3.x |
| i18n | next-intl (App Router, server components); Russian only in v1 | 4.x |

### Quality

| Concern | Choice | Version line* |
|---|---|---|
| Lint and format | Biome | 2.x |
| Unit and integration tests | Vitest | 5.x |
| End-to-end tests | Playwright | 1.x |
| Git hooks | Lefthook | 2.x |
| Import boundaries | dependency-cruiser | 18.x |

\* Version lines as of the last move to a new major line. Exact versions live in `pnpm-lock.yaml`,
which is committed.
Minor and patch upgrades within a line need no ADR change. Moving to a new major line is a
deliberate change in its own PR (`dependency-upgrade` skill) and updates this table.

### Not Decided Here

- Hosting, deployment, observability, payments — separate ADRs.
- Any further tool a later issue needs (e.g. a general API rate limiter, an email provider) is
  chosen in that issue and recorded by a new ADR. Until recorded, that concern is not "covered".
- Sports-data and odds provider — decided after a spike, in its own ADR.
- Module structure, boundaries and cross-cutting patterns — [ADR-003](003-architecture-principles.md).

## Consequences

- Positive: one language and one datastore; types flow from the database (Prisma schema) through the
  API (Zod, Hono RPC) to the UI; little infrastructure to run; every chosen library is
  mainstream and publishes agent-readable docs.
- Negative:
  - Hono imposes no architecture. Without enforced structure, logic drifts into route handlers.
    ADR-003 must define the module layout, and dependency-cruiser must enforce it in CI before
    the API grows.
  - Hono RPC type inference slows the TypeScript server on a large route tree. ADR-003, section
    "API Conventions", sets the mitigation (a sub-app and client type per module).
  - Agents know Hono and Better Auth less well than Express, and the APIs of Hono, Better Auth
    and Prisma changed across major versions (Prisma 7 requires a driver adapter and a generated
    client path). Agents must check the installed version and its docs rather than rely on
    memory (see Enforcement).
  - Prisma's query builder does not cover heavy analytical SQL (window functions, corridor
    aggregates). Those queries are written as TypedSQL files and live in the module's
    `infrastructure/`, never in handlers.
  - Odds snapshots grow by about 150M rows a year per bookmaker at 30-minute refresh. Their
    table is partitioned by time from the start, so moving to TimescaleDB later stays possible.

## Enforcement

Enforced:

- `package.json` dependencies are checked by the `adr-validator` subagent against this ADR. A
  dependency for a concern listed here that is not the chosen tool needs a superseding ADR.
Guidance (not enforced by a checker):

- Agents look up the installed version (`pnpm list <pkg>`) and the library's current docs before
  writing code against an API they are not sure of. Documentation entry points:

  | Library | Agent-readable docs |
  |---|---|
  | Hono | <https://hono.dev/llms.txt> |
  | Prisma | <https://www.prisma.io/docs/llms.txt> |
  | Next.js | <https://nextjs.org/docs/llms.txt> |
  | Better Auth | <https://www.better-auth.com/llms.txt> |
  | shadcn/ui | <https://ui.shadcn.com/llms.txt> |
  | Zod | <https://zod.dev/llms.txt> |
  | grammY | <https://grammy.dev/llms.txt> |
  | Vitest | <https://vitest.dev/llms.txt> |
  | Turborepo | <https://turborepo.com/llms.txt> |
  | TanStack | <https://tanstack.com/llms.txt> |

- **Context7 MCP** (declared in `.mcp.json`) serves version-specific documentation for the
  libraries above and is the first lookup when an agent is unsure of an API.
- **Upgrades** follow the `dependency-upgrade` skill: release notes and changelog between the
  installed and target versions are read and summarized in the PR; one package (or package
  family) per PR.
- **Library Rules:** a library pitfall discovered during work becomes a one-line rule in the
  `Library Rules` section of the nearest `AGENTS.md`, in the same PR.
