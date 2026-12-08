# apps/api

The HTTP composition root (ADR-003 section 1): it wires config, the database, the logger and the
modules from `@smart-bet/core`, and mounts their routes. Business rules, module recipes and
backend Library Rules live in `packages/core/AGENTS.md`.

- Wiring: `src/main.ts` builds the modules; `src/app.ts` mounts their routes and owns only
  the few routes that belong to no module (such as `/flags`, ADR-004 section 3).
  `src/test-access.ts` builds the same app for tests.
- Module integration tests live here as `src/*.int.test.ts` (`pnpm db:up`, then
  `pnpm test:integration`). `src/routes.test.ts` checks that every route declares its policy.
- Operator commands (the `package.json` scripts that run a file in `src/`, such as `invite`)
  run as `pnpm --filter @smart-bet/api run <name>`.

## Library Rules

Rules for this app live in `packages/core/AGENTS.md`, "Library Rules", with the other backend
rules.
