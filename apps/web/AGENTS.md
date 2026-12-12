# apps/web

The user-facing Next.js app. Read this with the root `AGENTS.md`; ADR-003 section 10, ADR-004
section 3 (flags), ADR-005 with its amendments (sessions), ADR-006 (access expiry) and ADR-007 (what
web and admin share) govern it. The Next.js, next-intl and Playwright rules below apply to
`apps/admin` too.

## Commands

- `pnpm --filter @smart-bet/web dev` (port 3000; needs the API running).
- `pnpm --filter @smart-bet/web typecheck` runs `next typegen` first, so `PageProps<"/route">`
  and route types are current.
- `pnpm vitest run --project unit apps/web/src/<path>` for one area's unit tests.
- `pnpm --filter @smart-bet/web test:e2e`, or `pnpm test:e2e` for web and admin. Web's tests
  start their own API on port 3101 over the `smartbet_test` database, which they migrate and seed
  (`apps/api/e2e/seed.ts`, data in `e2e/baza-data.ts`), so they need `pnpm db:up`.

## Layout

- `src/app/` — routes. A page composes features: it reads the session and flags, calls the
  feature's server functions and renders its components. No business logic in a page.
- `src/features/<feature>/` — one product area. A feature never imports another feature
  (dependency-cruiser). Follow admin's file names for the same roles:
  - `api.ts`: server-side calls to the API, returning `{ ok: true, … } | { ok: false, error }`
    with `error` a message key;
  - `view.ts`: pure mapping from API data to what the screen shows, unit-tested;
  - `actions.ts`: `"use server"` actions the browser calls;
  - `errors.ts`: API error codes to message keys;
  - `<name>-screen.tsx` and smaller components.
  Web's `feedback` predates these names: its `send.ts` plays the part of `api.ts`.
- `src/lib/` — the shared layer of this app: code several features use. It never imports
  `features/`. New shared code goes there now; the existing `src/components/` moves there, and a
  dependency-cruiser rule starts checking the import, in
  [SMA-114](https://linear.app/smart-bet/issue/SMA-114).
- Code admin needs too goes to `packages/web-platform` (server plumbing) or `packages/ui`
  (components), never copied (ADR-007).
- `src/config.ts` is the only app file that reads `process.env`, apart from the `NEXT_RUNTIME`
  check in `instrumentation.ts` and tool config files (ADR-004 section 2, ADR-007). `src/flags.ts`
  reads flags; `src/i18n/` holds the request config and the formatters.
- `messages/ru.json` — every user-facing string, one top-level namespace per page or feature.
  A Biome plugin refuses hard-coded UI text.
- `e2e/` (specs are `*.spec.ts`) and `playwright.config.ts` — the only places Playwright may be
  imported.

## Recipes

### Add a page or a feature

1. Put the route in `src/app/<route>/page.tsx` and type its props with the generated
   `PageProps<"/<route>">` (a route group such as `(access)` is not part of the route). Web's
   invite and reset-password pages still hand-type their props
   ([SMA-114](https://linear.app/smart-bet/issue/SMA-114)); do not copy that.
2. Run the page's checks at the top of the page itself, not in a layout: Next renders a layout in
   parallel with its page, so a layout cannot stop the page. First the flag: a page behind one
   calls `requireWebFlag(name)`, which renders "not found" while it is off. A signed-in page also
   checks `requireWebFlag("accounts")`, then calls `requireActiveAccount()`, which throws while
   `accounts` is off because the account routes it reads answer 404. (Web's `(access)` layout
   still gates the flag; it moves to the pages in
   [SMA-114](https://linear.app/smart-bet/issue/SMA-114).)
3. A flagged page's navigation link is shown only when `isWebFlagOn(name)` is true (ADR-004
   section 3). The flag must be visible to web in the contracts flag list; the API still
   enforces it.
4. Keep the page a server component. Put `"use client"` on the smallest interactive leaf (a
   form, a button, the grid), not on the page or a whole screen. A `DataGrid` needs a client
   wrapper that defines its columns, because columns hold functions that cannot cross from server
   to client. Admin's audit and feedback grids show this split.
5. Call the API from the feature's `api.ts` with `apiClient`; the page or action builds the
   request with `apiRequest` (both from `@smart-bet/web-platform/server`). Send the call with
   `apiCalls` (`calling`, `refusal`, `readBody`, also from `/server`) and map answers with
   `errorKeyByCode` (`@smart-bet/web-platform`), as admin does; `features/baza/api.ts` is web's
   example. Web's `feedback` and `access` still call the API by hand
   ([SMA-114](https://linear.app/smart-bet/issue/SMA-114)). A write from the
   browser goes through a server action in `actions.ts`, except `/api/auth/*`, which the browser
   posts through the auth proxy (ADR-005).
6. Show what the API allows (for example a list of permitted actions), never derive it from role
   names in the UI (ADR-003 section 9). Admin's users screen still does
   ([SMA-116](https://linear.app/smart-bet/issue/SMA-116)).
7. Add the strings to `messages/ru.json` under the page's namespace, and format numbers and dates
   with the formatters in `src/i18n/format.ts`. Show a rate with web's `Rate`
   (`src/components/rate.tsx`), which adds its sample size, and nothing that flags or mutes a
   small sample. When every rate on a screen was computed for one `asOf` (fetch them with the
   page's `asOf`), the screen shows it once, as one "Данные на …" line, not on each rate; a rate
   computed for another moment shows its own `asOf` (ADR-003 section 10). Show times in the
   browser's zone (`requestTimeZone()`, UTC until the browser has reported it) without naming
   the zone.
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
- Next.js 16 `not-found.tsx`: render a `<title>` in the component as well as exporting its
  metadata, not the metadata alone — a page that calls `notFound()` streams its layout's
  metadata, so the tab shows the layout's title.
- Next.js 16 `next dev`: keep `agentRules: false` in `apps/web/next.config.ts` and
  `apps/admin/next.config.ts`, not the default — run by an AI agent (e2e tests included), it
  writes its own `AGENTS.md` into the app.
- Playwright WebKit on macOS: press `Alt+Tab` to move focus to buttons, not `Tab` — it follows
  Safari's default, where Tab skips buttons.
- Playwright on a server-rendered page: type inside `expect(...).toPass()` until the typing's
  effect shows (`typeUntil` in `e2e/baza.spec.ts`), not once after the field is visible or has a
  `__reactFiber` key — text typed before React commits the hydration is lost, in WebKit too.
- Next.js 16 `next dev` in e2e: warm up API route handlers (`e2e/warm-up.ts`) and wait for the
  form's API response, not only warm pages and assert the next URL — a route compiles on its
  first request (the auth proxy took 9.5 s in CI).
