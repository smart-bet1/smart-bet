# ADR-011: odds-collector ingests match and odds data, and archived pre-match odds count as known at kickoff

**Status:** Proposed
**Date:** 2026-12-10
**Deciders:** Artsiom (Smart Bet team)

Amends [ADR-002](002-technology-stack.md):

- "Context": the fixed language and package manager (TypeScript, pnpm) bind this repository;
  the ingestion service below has its own.

Amends [ADR-003](003-architecture-principles.md):

- section 1 "Shape of the System": a second deployable lives outside this repository;
- section 3 "Data": its tables are not in the Prisma schema;
- section 4 "Analytics Correctness": a record is visible as of `asOf` by the time it became
  available, which for archived pre-match odds is the kickoff, not the time we received them;
- sections 6 "Background Work" and 7 "External Data Providers": provider adapters and ingestion
  jobs run in that service, not in `apps/worker`.

Where they disagree, this ADR wins.

## Context

[ADR-003](003-architecture-principles.md) places ingestion in `apps/worker` and the provider
adapters in a backend module, with every table in the Prisma schema. The provider is still being
chosen ([SMA-5](https://linear.app/smart-bet/issue/SMA-5)), but the team already collects data
with [`smart-bet1/odds-collector`](https://github.com/smart-bet1/odds-collector):

- a separate repository and image (JavaScript on Node.js, npm, `pg`, pg-boss, Zod), deployed to
  the dev stand from its own `main`;
- its worker writes into the `smartbet` database, in its own schemas `odds_collector` (data) and
  `odds_collector_jobs` (its queue), owned by its own database role;
- data in long format: a fixture, its captures (one per source page: competition, teams and score
  as text, kickoff, bookmaker, phase, `received_at`), and one row per price (market, line,
  selection, `numeric(9,4)`);
- an archive of five seasons of finished matches, plus an hourly refresh of yesterday, today and
  tomorrow that also stores fixtures that have not started.

Nothing in this repository reads that data yet. Two questions block the canonical schema
([SMA-35](https://linear.app/smart-bet/issue/SMA-35)) and База:

1. Where ingestion lives, and how this repository reads what it collects.
2. When an archived price counts as known. Under ADR-003 a record is visible as of `asOf` only if
   `receivedAt < asOf`. An archive loaded today has today's `receivedAt`, so every backtest of a
   past date would see none of it.

The archived prices are pre-match: the source pages state that they are pre-match values, and the
Asian handicap 0 prices are closing prices. The product compares today's pre-match line with past
matches, so history must be pre-match too.

## Options Considered

**Where ingestion lives**

| Option | Trade-offs |
|---|---|
| Move the collector into `apps/worker` now | One codebase and stack. Rewrites a working service before the provider is chosen, and takes the ingestion work away from the person running it. |
| This repository queries the collector's tables directly | No copy. Couples every analytics query to another repository's format: text team names, no `asOf` column, no Prisma types; any change there breaks База. |
| **The collector stays a separate service; this repository imports read-only** | The collector's tables become a provider format behind one adapter. Costs an import job and a second copy of the data. |

**When an archived price counts as known**

| Option | Trade-offs |
|---|---|
| Keep `receivedAt < asOf` | Strict, but the archive never serves a backtest of a past date; honest history starts only from our own live collection. |
| Use the provider's observation time | Exact, but the collector does not store it, its time zone is unconfirmed, and not every source has one. |
| **Archived pre-match odds are known at kickoff** | Simple and true for any pre-match price. Ignores how many hours before kickoff the price was taken; accepted. |

## Decision

### The ingestion service

- `odds-collector` is Smart Bet's ingestion service: provider adapters, payload validation,
  scheduling, archive backfill and the upcoming line run there. ADR-003's rules for them still
  hold inside it: validated payloads, idempotent and resumable jobs, append-only prices, every
  record keeps its source and time received.
- It owns the schemas `odds_collector` and `odds_collector_jobs` and manages their DDL itself.
  Its stack is its own; [ADR-002](002-technology-stack.md) binds this repository.
- This repository never writes to those schemas, and the collector never writes to ours.

### Reading it here

- A worker job in this repository reads `odds_collector` read-only and maps it into our own
  tables (championships, teams, fixtures, results, odds), managed by Prisma as ADR-003 section 3
  says. Team and competition names are mapped to our own IDs there.
- That job's adapter, in a backend module's `infrastructure/`, is the only code that knows the
  collector's tables. It validates what it reads and treats them like any provider payload
  (ADR-003 section 7). API routes and analytics read only our tables.

### When a record counts as known

- Every price and result we store has an `availableAt`: the moment it became known. A record is
  visible as of `asOf` only if `availableAt < asOf`. `receivedAt` is still stored, for audit.
- A price we collected ourselves before kickoff: `availableAt = receivedAt`.
- An archived pre-match price: `availableAt` is the fixture's kickoff.
- A result is known only after the match has ended; how that moment is set for archived results is
  defined once in [SMA-35](https://linear.app/smart-bet/issue/SMA-35) and checked by
  `analytics-reviewer`.
- A price taken after kickoff is not a pre-match price and is not stored as one.

### Which price a match shows

- History and the line use the same kind of price: pre-match. For each market of a fixture, База
  and twins use the latest pre-match price available as of `asOf`. Where two sources give the same
  market, one fixed source order decides, set in
  [SMA-35](https://linear.app/smart-bet/issue/SMA-35).
- Each stored price keeps its source and bookmaker. The UI does not label a price as an average or
  as a single bookmaker's.

## Consequences

- Positive: the data path to База is unblocked with the data that already exists, whichever
  provider [SMA-5](https://linear.app/smart-bet/issue/SMA-5) picks; a new source changes the
  collector and the import adapter, nothing else.
- Positive: look-ahead stays a query rule: `availableAt < asOf`, the same for live and archived
  data.
- Negative: two repositories with two stacks, deployed separately. A change to the collector's
  tables can break the import; the adapter's validation makes it fail loudly, not load bad data.
- Negative: archived averages over several bookmakers are not prices one could bet at, so flat
  profit on them is approximate. The team accepted this and does not show it.
- Negative: no price collected before kickoff has been verified yet: the collected leagues had no
  upcoming fixtures when this was written.

## Enforcement

- `analytics-reviewer` checks every query that feeds analytics for `availableAt < asOf`.
- An integration test in [SMA-35](https://linear.app/smart-bet/issue/SMA-35): an archived price is
  invisible as of a moment before its fixture's kickoff and visible after it.
- A repository test fails when `odds_collector` appears outside the import adapter.
- This repository's database role gets only `SELECT` on `odds_collector`, set up with
  [SMA-35](https://linear.app/smart-bet/issue/SMA-35).
