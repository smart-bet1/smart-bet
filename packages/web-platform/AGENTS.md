# packages/web-platform

Code both frontends need (ADR-007, "Shape"): the API client and request headers, client-IP
resolution, the `/api/auth/*` proxy, the session reader and the flag reader.

- When web and admin both need a helper, it lives here (server plumbing) or in `packages/ui`
  (components), never as a copy in each app. What only one app needs stays in that app.
- No feature code, no `process.env`: each app passes typed settings from its own config.
- No `packages/core` except type-only imports, and no database (dependency-cruiser).
- `src/index.ts` runs anywhere, the browser included; `src/server.ts` is server-only (it imports
  `server-only`). Put anything that reads the request or sends the browser's cookies in
  `server.ts`.
- Next.js, next-intl and Playwright rules are in `apps/web/AGENTS.md`.
