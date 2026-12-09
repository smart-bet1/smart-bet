# packages/web-platform

Code both frontends need (ADR-007, "Shape"); `src/index.ts` and `src/server.ts` show what exists.

- When web and admin both need a helper, it lives here (server plumbing) or in `packages/ui`
  (components), never as a copy in each app. What only one app needs stays in that app.
- No feature code, no `process.env`: each app passes typed settings from its own config.
- No `packages/core` except type-only imports, and no database (dependency-cruiser).
- `src/index.ts` runs anywhere, the browser included; `src/server.ts` is server-only (it imports
  `server-only`). Put anything that reads the request or sends the browser's cookies in
  `server.ts`.

## Library Rules

Rules for Next.js and the other frontend libraries live in `apps/web/AGENTS.md`, "Library
Rules"; repo-wide ones in the root `AGENTS.md`.
