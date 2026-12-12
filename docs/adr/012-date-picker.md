# ADR-012: Date picker

**Status:** Proposed
**Date:** 2026-12-12
**Deciders:** Artsiom (Smart Bet team)

Amends [ADR-002](002-technology-stack.md):

- "Decision", "Frontend": adds a row for the date picker;
- "Enforcement": a dependency-cruiser rule keeps date-fns out of our code.

It changes no other tool choice. Where they disagree, this ADR wins.

## Context

База filters matches by kickoff day. Two native date fields did this, and they are awkward: a
click in the middle of the field lands on the year, and the year does not fit
([SMA-151](https://linear.app/smart-bet/issue/SMA-151), finding 1).
[SMA-169](https://linear.app/smart-bet/issue/SMA-169) replaces them with one range picker: a
calendar, ready periods and a reset. It must work on a phone and from the keyboard.

[ADR-002](002-technology-stack.md) picks shadcn/ui for components, but a calendar is not a plain
shadcn component: the shadcn Calendar is built on a separate library, as the Chart is built on
Recharts, which ADR-002 lists in a row of its own. No row covers a date picker.

## Options Considered

- **react-day-picker through the shadcn/ui Calendar:**
  - the library the shadcn Calendar is written for;
  - has range selection, Russian names and a keyboard grid;
  - the picker's popover (shadcn Popover) comes from `radix-ui`, which we already use;
  - brings date-fns and `@date-fns/tz` as its own dependencies.
- **A calendar grid written by hand in `packages/ui`:**
  - no new dependency;
  - we would write and maintain the keyboard date grid, range selection, week start and month
    navigation ourselves.
- **Native date fields around new buttons for periods and reset:**
  - no dependency;
  - keeps the problem SMA-151 reports.

## Decision

- **react-day-picker, through the shadcn/ui Calendar component, is the date picker.** It joins
  ADR-002's "Frontend" table:

  | Concern | Choice | Version line* |
  |---|---|---|
  | Date picker | react-day-picker, through the shadcn/ui Calendar component | 10.x |

  The package name is `react-day-picker`, the one the shadcn Calendar imports. Version 10 also
  offers the name `@daypicker/react`; we keep `react-day-picker` so the Calendar matches shadcn's.
- **Only `packages/ui` depends on it.** Apps use the shared components built on it and never
  import it, unlike the Chart, whose apps compose Recharts parts themselves. Its docs: Context7
  (`/gpbl/react-day-picker`) or <https://daypicker.dev>.
- **date-fns comes in only as react-day-picker's dependency.** Our code does not import date-fns
  or `@date-fns/*`. Choosing a date library for application code needs its own decision.

## Consequences

- Positive:
  - one tested calendar with range selection, Russian names and keyboard support;
  - the Calendar stays close to shadcn's, so its updates are easy to take.
- Negative:
  - two transitive date libraries (date-fns, `@date-fns/tz`) are installed, and only the parts
    react-day-picker uses reach the bundle;
  - our copy of the shadcn Calendar differs from shadcn's where our Button differs
    (`packages/ui/AGENTS.md`, "Library Rules").

## Enforcement

- The dependency-cruiser rule `date-fns-only-through-day-picker` refuses an import of date-fns or
  `@date-fns/*` from our code (`pnpm boundaries`, part of `pnpm check`).
  `scripts/boundaries.test.ts` proves it fires.
- The dependency-cruiser rule `day-picker-only-in-ui` refuses an import of react-day-picker from
  outside `packages/ui`, with a case in the same test.
