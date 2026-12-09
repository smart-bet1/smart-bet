# apps/admin

The admin Next.js app on its own origin (ADR-007). It follows `apps/web/AGENTS.md` — layout,
recipes and Library Rules — and the root `AGENTS.md`. Only what differs is here.

- Every page, and its `generateMetadata`, calls `await requireAdmin()` first, before anything
  else; `src/app/admin-pages.test.ts` fails a page that does not. Only `sign-in` is outside it.
- A page behind a flag then calls `requireFlag(name)` from `src/flags.ts`, and a link to it is
  shown only under `isFlagOn(name)`, unless the linking file is itself behind the flag (or only
  flagged pages import it); `src/app/admin-pages.test.ts` fails an unchecked literal link. The
  flag must be visible to web (ADR-007, "Shape").
- Use `src/lib/admin-page.tsx` for the list and detail page shell and `src/lib/cursor-pager.tsx`
  for cursor navigation. Pages render errors as `<FormMessage tone="error">` with a key under
  the page's namespace (usually `errors.*`); see `src/app/users/page.tsx`.
- `src/server-api/` holds the API call plumbing and error mapping all admin features share
  (`apiCalls`, `errorKeyByCode`); a feature's `api.ts` uses them and never writes its own. It
  becomes `src/lib/`, and moves to `packages/web-platform` where web needs it too, in
  [SMA-114](https://linear.app/smart-bet/issue/SMA-114).
- Writes go through server actions (`actions.ts`): the browser posts to the admin app, which
  calls `/api/admin/*` with the admin's cookie and origin. Web never calls `/api/admin/*`.
- `pnpm --filter @smart-bet/admin dev` serves on 127.0.0.1:3002.

## Library Rules

Rules for this app live in `apps/web/AGENTS.md`, "Library Rules".
