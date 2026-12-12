# packages/ui

Shared components and design tokens for web and admin (ADR-003 section 10). Built on shadcn/ui
and Tailwind CSS 4.

- `src/styles/globals.css` holds the design tokens: the only place with colour values.
  Components use token utilities (`bg-background`, `text-muted-foreground`, …), never raw colours
  or Tailwind palette classes; `pnpm check:colors` enforces it, and
  the root `scripts/design-tokens.test.ts` checks the contrast of every text pair.
- `src/index.ts` exports the components; `package.json` "exports" lists the deep paths the apps
  may also import (such as `./components/*`). A component holds no feature logic and no app
  strings: labels come in as props.

## Add a component

1. Check that no component here already does it; extend one before adding another.
2. For a shadcn component, run the CLI in `packages/ui` with `--view` and write the file as the
   rules below say; otherwise write it by hand under `src/components/`.
3. Style it with tokens only. Every text the user sees comes in as a prop, so each app passes its
   own translated strings.
4. Export it from `src/index.ts`.
5. Test behaviour that is not plain markup (`*.test.tsx`), and run `pnpm check`.

## Library Rules

Format and upkeep: root `AGENTS.md`, "Library Rules".

- Tailwind CSS 4 in this workspace: keep `@source "../"` in `packages/ui/src/styles/globals.css`,
  not automatic detection alone — Tailwind skips `node_modules`, where `@smart-bet/ui` is linked.
- shadcn CLI: run it in `packages/ui` and keep every `components.json` alias (including `hooks`)
  exported from `packages/ui/package.json`, not only the ones in use — the CLI refuses to add
  anything while any alias is unresolvable.
- shadcn CLI 4 `add` in packages/ui: write the file from `--view` output with `cn` imported from
  `../lib/utils.ts`, not apply it as generated — it emits `import { cn } from "cn"` and would
  install an unrelated `cn` package.
- shadcn CLI 4 `add chart`: write only `chart.tsx`, with its selectors that match a stroke colour
  by value made unconditional token utilities, not the generated file and its `card` dependency —
  `pnpm check:colors` refuses the hex values in them, and the chart does not use the card.
- TanStack Table 9 sorting: give a sortable column an `accessorFn` (or key) and set
  `sortDescFirst` explicitly, not rely on `enableSorting` alone — `getCanSort()` is false without
  an accessor, and the first direction is otherwise guessed from the first row's value.
- shadcn CLI 4 `add calendar`: style the day and navigation buttons with `buttonVariants` and
  `size-(--cell-size)`, not `<Button size="icon">` — our Button has no icon sizes.
- react-day-picker 10: read a day's ISO date from the `data-day` on its `td`, not add one to the
  day button — the library already sets it, and a second one makes the locator ambiguous.
- Radix Popover holding a tall panel (the date picker): cap it with
  `max-h-(--radix-popover-content-available-height) overflow-y-auto`, not leave it uncapped — on a
  phone it opens partly off-screen, where nothing can scroll it into reach.
