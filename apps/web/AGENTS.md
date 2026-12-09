# apps/web

The user-facing Next.js app. Read this with the root `AGENTS.md`; ADR-003 section 10, ADR-004
section 3 (flags), ADR-005 (sessions) and ADR-007 (what web and admin share) govern it. The
Next.js, next-intl and Playwright rules below apply to `apps/admin` too.

## Commands

- `pnpm --filter @smart-bet/web dev` (port 3000; needs the API running).
- `pnpm --filter @smart-bet/web typecheck` runs `next typegen` first, so `PageProps<"/route">`
  and route types are current.
- `pnpm vitest run --project unit apps/web/src/<path>` for one area's unit tests.
- `pnpm --filter @smart-bet/web test:e2e`, or `pnpm test:e2e` for web and admin.

## Layout

- `src/app/` — routes only. A page composes features: it reads the session and flags, calls the
  feature's server functions and renders its components. No business logic in a page.
- `src/features/<feature>/` — one product area. A feature never imports another feature
  (dependency-cruiser). Follow admin's file names for the same roles:
  - `api.ts`: server-side calls to the API, returning `{ ok: true, … } | { ok: false, error }`
    with `error` a message key;
  - `view.ts`: pure mapping from API data to what the screen shows, unit-tested;
  - `actions.ts`: `"use server"` actions the browser calls;
  - `errors.ts`: API error codes to message keys;
  - `<name>-screen.tsx` and smaller components.
- `src/lib/` — the shared layer of this app: code several features use (decided 2026-12-09; the
  current `src/components/` moves there in
  [SMA-114](https://linear.app/smart-bet/issue/SMA-114)). It never imports `features/`.
- Code admin needs too goes to `packages/web-platform` (server plumbing) or `packages/ui`
  (components), never copied (ADR-007).
- `src/config.ts` is the only file that reads `process.env` (ADR-004 section 2). `src/flags.ts`
  reads flags; `src/i18n/` holds the request config and the formatters.
- `messages/ru.json` — every user-facing string, one top-level namespace per page or feature.
  A Biome plugin refuses hard-coded UI text.
- `e2e/*.spec.ts` — Playwright; the only place Playwright may be imported.

## Recipes

### Add a page or a feature

1. Put the route in `src/app/<route>/page.tsx` and type its props with the generated
   `PageProps<"/<route>">`.
2. Run the page's checks at the top of the page itself, not in a layout: Next renders a layout in
   parallel with its page, so a layout cannot stop the page. A signed-in page calls
   `requireActiveAccount()` first. (Web's `(access)` layout still gates the flag; it moves to the
   pages in [SMA-114](https://linear.app/smart-bet/issue/SMA-114).)
3. A page behind a flag calls `requireWebFlag(name)`, which renders "not found" while it is off,
   and its navigation link is shown only when `isWebFlagOn(name)` is true (ADR-004 section 3).
   The flag must be visible to web in the contracts flag list; the API still enforces it.
4. Keep the page a server component. Put `"use client"` on the smallest interactive leaf (a
   form, a button, the grid), not on the page or a whole screen. A `DataGrid` needs a client
   wrapper that defines its columns, because columns hold functions that cannot cross from server
   to client.
5. Call the API through the feature's `api.ts` with `apiRequest`/`apiClient` from
   `@smart-bet/web-platform/server`; a write from the browser goes through a server action in
   `actions.ts`.
6. Show what the API allows (for example a list of permitted actions), never derive it from role
   names in the UI. Admin's users screen still does
   ([SMA-116](https://linear.app/smart-bet/issue/SMA-116)).
7. Add the strings to `messages/ru.json` under the page's namespace, and format numbers and dates
   with the formatters in `src/i18n/format.ts`. A rate is shown with its sample size and `asOf`
   (ADR-003 section 10).
8. Test: `view.ts` and `api.ts` with unit tests; a critical user path with one Playwright spec in
   `e2e/`.

## Library Rules

Format and upkeep: root `AGENTS.md`, "Library Rules".

- Next.js 16 instrumentation (web, admin): to stop startup on bad config, exit in a Node-only
  file imported behind a literal `process.env.NEXT_RUNTIME === "nodejs"` check, not by throwing
  from `register()` — Next logs the error and keeps serving 500s.
- next-intl `createFormatter`: pass an `onError` that throws, not the default — it reports bad
  input (e.g. an unknown time zone) to the console and returns a fallback string.
- next-intl `dateTime`: always pass a `timeZone`, not rely on the request config — without one it
  falls back to the server's time zone.
- Next.js 16 `next dev`: keep `agentRules: false` in `apps/web/next.config.ts` and
  `apps/admin/next.config.ts`, not the default — run by an AI agent (e2e tests included), it
  writes its own `AGENTS.md` into the app.
- Playwright WebKit on macOS: press `Alt+Tab` to move focus to buttons, not `Tab` — it follows
  Safari's default, where Tab skips buttons.
