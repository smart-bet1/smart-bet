# packages/core

Backend business modules and platform code, shared by `apps/api` and `apps/worker`. Read this
with the root `AGENTS.md` and the ADRs the register (`docs/adr/README.md`) lists for ADR-003:
ADR-003 and ADR-004 govern layout, data, jobs and flags here, and ADR-005 to ADR-010 govern
access, admin and email code. The recipes below
point to the ADRs rather than restate them.

## Commands

- `pnpm --filter @smart-bet/core typecheck`; `pnpm vitest run --project unit
  packages/core/src/<path>` for one area's unit tests.
- `pnpm boundaries`: dependency-cruiser checks the layering below.
- `pnpm db:up`, then `pnpm test:integration`: behaviour against PostgreSQL. Module tests live in
  `apps/api/src/*.int.test.ts`, next to the routes they call, or next to the store for a module
  without routes; platform tests next to their code.
- `pnpm db:migrate:new <name>` (needs `pnpm db:up`) creates a migration from
  `prisma/schema.prisma` without applying it; `pnpm db:migrate` applies pending ones.
  `src/generated/` is Prisma's output: never edit it.

## Layout

- `src/modules/<module>/` — one business capability (ADR-003 section 2):
  - `domain/`: pure types and rules.
  - `application/`: use cases; `application/ports.ts` declares the interfaces they need.
  - `infrastructure/`: implements those ports (Prisma stores, external clients); the only layer
    that uses the database client.
  - `http/`: the module's `OpenAPIHono` sub-app; a handler validates, calls one use case and maps
    the result.
  - `index.ts`: the public surface. `createX(deps)` wires the store, use cases and routes; it
    exports what other modules and the composition roots may use, and the `XClient` routes type.
- `src/platform/<concern>/` — cross-cutting infrastructure (e.g. config, flags, the database
  client, the logger), each behind its own `index.ts`. No business rules; never imports `modules/`
  (ADR-004 section 2).
- Request and response schemas and cursors shared with the frontends live in
  `packages/contracts/src/`, one file per API area, not here.
- A rule two modules need lives in one function that both call, never in two copies kept in step
  by a comment: a pure rule in `packages/contracts` or `packages/analytics`, otherwise exported
  from the owning module's `index.ts` and called from `application/` or `infrastructure/`
  (`domain/` imports no other module). A copy an ADR allows on purpose is the exception.

## Recipes

### Add a module

1. Check that no existing module owns the capability; a module is a business capability, not a
   technical layer (ADR-003 section 2).
2. Create `domain/`, `application/` (with `ports.ts`), `infrastructure/` and `http/` as needed,
   and `index.ts` with `createX(deps)`, `export type X = ReturnType<typeof createX>` and
   `export type XClient = X["routes"]`.
3. Use another module only through its `index.ts`, and take what it gives as a dependency of
   `createX` (e.g. `requirePermission` from access).
4. Export `createX` and its types from `src/index.ts`.
5. When the module has routes, wire it in `apps/api/src/main.ts`, `createApp`'s `AppDeps`
   (`apps/api/src/app.ts`) and `createTestApp` (`apps/api/src/test-access.ts`).
6. Run `pnpm check` (it includes `pnpm boundaries`) and `pnpm test:integration`.

### Add an endpoint

1. Put the request and response schemas in the contracts file for that API area
   (`packages/contracts/src/`), exported from that package's `index.ts`.
2. Declare the route with `createRoute` in the module's `http/routes.ts`, on a sub-app built
   with `createOpenApiRoutes()` (`platform/http`; a Biome plugin refuses a bare `OpenAPIHono`).
3. Put the policy in `createRoute({ middleware })`: first a permission (`requirePermission(...)`
   from access) or `publicRoute()`. A route that a role without `access.permanent` may call then
   declares the feature it serves (`requireEntitlement(...)` from entitlements) or
   `noEntitlement()`; admin-only and public routes declare none (ADR-006).
   `apps/api/src/routes.test.ts` fails on a route that leaves out a required one.
4. A route behind a feature flag gets the flag gate from `platform/flags` in the module's
   `http/` (ADR-004 section 3). Use `app.use(path, asMiddleware(...))` only on paths the
   module owns. Admin write flags go in the module's `adminGates` sub-app, mounted before
   the shared `/api/admin/*` origin check in `apps/api/src/app.ts`. Other cookie-authenticated
   writes attach `sameOriginJson` for the web origin locally, as feedback submission does.
   Only the permission and the entitlement go in `createRoute({ middleware })`.
5. The handler calls one use case and maps application `Refusal`s with `onRefusal` and
   `refusalResponse` from `platform/http`; `errorResponse` declares the response in the route.
   No rules or queries in the handler.
   An admin action or a change of a user's access writes its audit record in the same
   transaction (ADR-003 section 9).
6. A list is cursor-paginated (ADR-003 section 5). Model it on the feedback inbox: the shared
   keyset cursor (`createdAtCursorSchema`, `createdAtCursor` in `packages/contracts/src/cursor.ts`),
   its own page limits in contracts (`FEEDBACK_PAGE_*`) and a keyset query in the store, in
   `createdAt, id` order.
7. Add integration tests in `apps/api/src/<module>.int.test.ts`: the success path and each guard
   the route has — 403 for a role without the permission (every admin route answers 403 to
   `user`), 403 `ACCESS_EXPIRED` after the access date when it needs an entitlement, 404 while its
   flag is off, 403 for a write from the other origin.

### Write fixtures data

1. Price and result rows are insert-only, and the database sets their `available_at` from the
   fixture's kickoff; do not pass or compute it.
2. Each such write locks its fixture row (`FOR SHARE`, in a trigger), and a kickoff change locks it
   `FOR UPDATE`. A transaction that touches several fixtures first locks them in id order
   (`SELECT … FROM fixture WHERE id IN (…) ORDER BY id FOR UPDATE`), or writes one fixture per
   transaction, so two writers cannot deadlock.

### Add a migration

1. Change `prisma/schema.prisma`, run `pnpm db:migrate:new <name>` and read the generated SQL.
   Never edit a migration that has been merged.
2. Expand → migrate → contract (ADR-003 section 3): add first; drop or rename only in a later PR,
   once no deployed code uses the old shape.
3. Timestamps are `timestamptz` (ADR-003 section 3), written `@db.Timestamptz(3)` as in the rest
   of the schema; odds are `@db.Decimal(9, 4)`, which is `numeric(9,4)`.
4. Every new filter, sort or cursor has an index that serves it (composite, in cursor order), or
   the PR says why not. Put the `EXPLAIN` of a new list query in the PR.
5. A plain `CREATE INDEX` blocks writes while it builds. A migration that locks or rewrites a
   large, often-written table says in the PR how long it locks, or splits the work into steps.
6. Run `pnpm db:migrate` and `pnpm test:integration`.

### Add a job

1. Declare it with `defineJob` and send it with `sendJob` (`platform/jobs`); the worker starts it
   with `workJobs`. The handler lives in the module's `jobs/`, an inbound adapter like `http/`: it
   checks its flag and calls one use case. `apps/worker/src/main.ts` builds the module and wires
   the handler and its schedule; `modules/fixtures/jobs/` is the first example
   ([SMA-109](https://linear.app/smart-bet/issue/SMA-109)).
2. Make it idempotent: running it twice gives the same result, with uniqueness enforced by the
   database (unique keys, `ON CONFLICT`), ADR-003 section 6.
3. An external side effect (mail, a provider call, an alert) follows claim → call → record, with
   a recovery path for claims that never finished (ADR-003 section 6).
4. A job behind a feature flag checks the flag when it starts and does nothing while it is off
   (ADR-004 section 3).
5. Test it against PostgreSQL in a `*.int.test.ts`, including a second run of the same job.
6. A job that brings data in or keeps it current is a data job: define it with
   `defineJob(name, { kind: "data" })` and export it from the module's `index.ts`, or the admin
   data health screen does not show it (`dataJobsIn` in `apps/api/src/main.ts`).

## Library Rules

Format and upkeep: root `AGENTS.md`, "Library Rules".

- API error codes: add new codes to `packages/contracts/src/errors.ts` and use its constants,
  not literals in routes or clients — the response schema and message maps stay in sync.
- Prisma 7: use the `prisma-client` generator with `moduleFormat = "esm"` and
  `importFileExtension = "ts"`, not `prisma-client-js` — its generated `.ts` client then runs
  under Node 24 type stripping with no build step.
- Prisma 7 config: set `datasource.url` in `prisma.config.ts` only when `DATABASE_URL` is set,
  not with `env("DATABASE_URL")` — `env()` throws when the variable is missing, which breaks
  `prisma generate` on a fresh install.
- pino 10 `formatters.bindings`: redact bindings in `child()` and `setBindings()` wrappers, not
  in `formatters.bindings` — pino applies that formatter to the root logger's `base` only.
- pino 10 `redact`: walk the value yourself (`platform/logger`) for keys at any depth, not
  `redact` paths — paths are fixed-depth and case-sensitive, so `user.Email` slips through.
- pg-boss 12 batches: start workers with `perJobResults: true` and settle each job, not by
  throwing — a throw from a batch handler fails every job in the batch.
- decimal.js: `import { Decimal } from "decimal.js"`, not the default import — under `nodenext`
  its CommonJS-typed `.d.ts` turns the default into a namespace without a constructor.
- Better Auth 1.7 `rateLimit`: set `enabled: true` and `storage: "database"` explicitly, not
  rely on the defaults — it is off outside production and kept in process memory.
- Better Auth 1.7 `rateLimit`: turn it off for `/get-session` with `customRules` (`false`), not
  leave it on the general rule — every page render then counts against one per-IP row, and users
  behind one NAT hit 429.
- Better Auth 1.7 client IP: set `advanced.ipAddress.ipAddressHeaders` to the one header web and
  admin set (`FORWARDED_CLIENT_IP_HEADER`), not the default `x-forwarded-for` — a proxy that
  appends to it leaves several entries, which resolve to no IP, and every client shares one bucket.
- Better Auth 1.7 invite-only sign-up: deny in `databaseHooks.user.create.before`, not with
  `emailAndPassword.disableSignUp` — that flag also blocks the server-side `auth.api.signUpEmail`.
- Better Auth 1.7 writes that must commit with a new account: in `databaseHooks`, write through
  `getCurrentAdapter(ctx.context.adapter)` (models declared as plugin `schema`, Prisma adapter
  with `transaction: true`), not a separate Prisma client — that commits outside sign-up's
  transaction.
- Better Auth 1.7 Prisma adapter: declare a jsonb column written through the adapter as
  `type: "string"` in a plugin `schema`, not `"json"` — the adapter reports no JSON support and
  stores a `"json"` object as a JSON string.
- Better Auth 1.7 `databaseHooks.*.create.after`: rely on it running after the surrounding
  transaction commits (`queueAfterTransactionHook`), not inside it — work in it does not roll back
  with the write, and a lock it takes cannot wait on the writer's own transaction.
- Better Auth 1.7 paths: log request paths through `loggablePath` (apps/api), not `c.req.path`
  raw — `GET /reset-password/:token` carries a live token in the path.
- @prisma/adapter-pg 7: pass `options: "-c TimeZone=UTC"` to `PrismaPg` (`platform/db`), not
  rely on the server's TimeZone — the adapter sends Dates without an offset, so a non-UTC session
  shifts every timestamp written and compared.
- Prisma 7.10 partial index: write `@@index([...], where: raw("…"))` with
  `previewFeatures = ["partialIndexes"]` in the generator, not hand-edited migration SQL — the
  next `db:migrate:new` would see the hand-written index as drift and drop it.
- Better Auth Prisma adapter: keep Prisma model names equal to Better Auth's (`User`,
  `RateLimit`) and rename tables with `@@map`, not the models — the adapter looks up
  `prisma.user`, `prisma.rateLimit` by Better Auth's names.
- @hono/zod-openapi 1.x: build route apps with `createOpenApiRoutes()` (`platform/http`), not a
  bare `new OpenAPIHono()` — without a `defaultHook` a failed schema answers 400 with the raw
  ZodError, not our error shape; `biome-plugins/no-bare-openapi-hono.grit` enforces it.
- @hono/zod-openapi 1.x: mount `OpenAPIHono` sub-apps and put a route's permission and
  entitlement in `createRoute({ middleware })`, not a plain `Hono` or `app.use` — only
  `OpenAPIHono` sub-apps reach the document, and `middleware` runs first, before validation.
- @hono/zod-openapi 1.x: describe free-form JSON in a response schema with `z.unknown()`, not
  `z.json()` — the OpenAPI generator recurses into `z.json()` until the stack overflows, and
  `/openapi.json` answers 500.
