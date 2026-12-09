# ADR-011: odds-collector ingests match and odds data, and archived pre-match odds count as known at kickoff

**Status:** Proposed
**Date:** 2026-12-10
**Deciders:** Artsiom (Smart Bet team)

Amends [ADR-002](002-technology-stack.md):

- "Decision" and "Enforcement": the stack and its checks bind this repository only; the ingestion
  service below keeps its own stack.

Amends [ADR-003](003-architecture-principles.md):

- section 1 "Shape of the System": this ADR is the one "a split needs"; a second deployable lives
  outside this repository, and the database is no longer owned by the backend alone;
- section 3 "Data": the collector's tables are not in the Prisma schema; for imported records,
  "provider" means the original source, and "time received" means the collector's;
- section 4 "Analytics Correctness": visibility is decided by `availableAt`, not `receivedAt`;
  the provider's kickoff time counts for pre-match prices; corrections to archived prices apply to
  past dates; fixtures, teams and championships are not filtered by `asOf`;
- section 6 "Background Work" and section 7 "External Data Providers": fetching from external
  sources runs in that service; `apps/worker` runs only the import from it.

It partly fills "ingestion and providers" in ADR-003's list of detailed ADRs to follow. Where they
disagree, this ADR wins.

## Context

[ADR-003](003-architecture-principles.md) places ingestion in `apps/worker` and provider adapters
in a backend module, with every table in the Prisma schema. The data provider is still being chosen
([SMA-5](https://linear.app/smart-bet/issue/SMA-5)), but the team already collects data with
[`smart-bet1/odds-collector`](https://github.com/smart-bet1/odds-collector):

- a separate repository and image (JavaScript on Node.js, npm, `pg`, pg-boss, Zod), deployed to
  the dev environment from its own `main`;
- its worker writes into the `smartbet` database, in its own schemas `odds_collector` (data) and
  `odds_collector_jobs` (its queue), owned by its own database role;
- data in long format: a fixture; its captures, one per source page, with competition, teams and
  score as text, kickoff in UTC, bookmaker, phase and `received_at`; and one row per price
  (market, line, outcome, `numeric(9,4)`);
- an archive of five seasons of finished matches, plus an hourly refresh of yesterday, today and
  tomorrow, which also stores fixtures that have not started.

All its prices are pre-match. The archive's main source states that its prices are pre-match
averages over several bookmakers, taken at an unstated time before kickoff; it names no bookmaker.
The Asian handicap 0 prices are one bookmaker's closing prices.

Nothing in this repository reads that data yet. Two questions block the canonical schema
([SMA-35](https://linear.app/smart-bet/issue/SMA-35)) and the historical match grid:

1. Where ingestion lives, and how this repository reads what it collects.
2. When an archived price counts as known. Under ADR-003 a record is visible as of `asOf` only if
   `receivedAt < asOf`. An archive loaded today has today's `receivedAt`, so every backtest of a
   past date would see none of it.

The product compares upcoming fixtures' pre-match odds with past matches, so history must be
pre-match too.

## Options Considered

**Where ingestion lives**

| Option | Trade-offs |
|---|---|
| Move the collector into `apps/worker` now | One codebase and stack. Rewrites a working service before the provider is chosen. |
| This repository queries the collector's tables directly | No copy. Couples every analytics query to another repository's format: text team names, no `asOf` column, no Prisma types; any change there breaks the match grid. |
| **The collector stays a separate service; this repository imports read-only** | The collector's tables become a source format behind one adapter. Costs an import job and a second copy of the data. |

**When an archived price counts as known**

| Option | Trade-offs |
|---|---|
| Keep `receivedAt < asOf` | Strict, but the archive never serves a backtest of a past date; honest history starts only from our own collection. |
| Use the source's observation time | Exact, but the collector does not store it and not every source has one. |
| **A pre-match price is known by kickoff at the latest** | Simple and true for any pre-match price. Ignores how long before kickoff it was taken; accepted. |

## Decision

### The ingestion service

- `odds-collector` is Smart Bet's ingestion service: it fetches from external sources, validates,
  schedules, backfills the archive and collects upcoming fixtures. ADR-003's rules for this work
  (validated payloads, idempotent and resumable jobs, append-only prices, every record keeps its
  source) apply inside it, reviewed in that repository.
- It owns the schemas `odds_collector` and `odds_collector_jobs` and manages their DDL itself.
  The rest of the `smartbet` database belongs to this repository. Neither side writes to the
  other's tables; the two integrate only through `odds_collector`.
- This ADR chooses no data provider. The provider and the sources whose data reaches users are
  recorded by their own ADR ([SMA-5](https://linear.app/smart-bet/issue/SMA-5)).

### Reading it here

- An import job in `apps/worker` reads `odds_collector` read-only and maps it into our own tables
  (championships, teams, fixtures, results, odds), managed by Prisma. Team and competition names
  are mapped to our own IDs there.
- Its adapter, in a backend module's `infrastructure/`, is the only code that knows the
  collector's tables. It validates what it reads like any provider payload. It imports only
  pre-match prices and rejects a capture without a kickoff or with any other phase, until an ADR
  defines live data. API routes and analytics read only our tables.
- An imported record keeps its original source (the capture's source page and bookmaker, if any),
  the collector's fixture ID, the collector's `received_at` as our `receivedAt`, and the time we
  imported it.
- This repository's runtime role has only `SELECT` on `odds_collector` and is not a superuser.
  Today every service connects as the database superuser, so the role and the grant are set up in
  `infra/` by the issue that adds the import, before it ships.

### When a record counts as known

- Every price and result we import has an `availableAt`, the moment it became known. A record is
  visible as of `asOf` only if `availableAt < asOf`.
- A pre-match price: `availableAt` is the earlier of its `receivedAt` and the fixture's kickoff.
  A price received before kickoff is known from then; one received later, like the whole archive,
  is known at kickoff.
- A result: known after the match has ended. The rule that sets that moment for results received
  after the match is decided with [SMA-35](https://linear.app/smart-bet/issue/SMA-35), and its PR
  writes it into this section.
- Fixtures, teams and championships are not filtered by `asOf`; a fixture carries its latest known
  kickoff.

### Which price a match shows

- Upcoming fixtures and history use the same kind of price: pre-match. For each market, line and
  outcome of a fixture, the match grid and twins use its latest pre-match price available as of
  `asOf`.
- When several prices for one market, line and outcome qualify, one fixed source order decides
  first, then the latest `receivedAt` within that source. The source order is decided with
  [SMA-35](https://linear.app/smart-bet/issue/SMA-35), and its PR writes it into this section.
- A backtest decides each fixture at a bet moment and sees other records only if their
  `availableAt` is before it. A fixture whose pre-match prices were all received after kickoff,
  as in the archive, is decided at its kickoff, at its latest pre-match price: those prices count
  as known at that moment (`availableAt` ≤ the bet moment). Bet moments before kickoff, such as a
  time-to-kickoff filter, apply only to prices we collected before kickoff, and are defined when
  backtests are built.
- CLV and odds movement are not computed from archived prices: each has one price per outcome.
- Each stored price keeps its source and, if known, its bookmaker. The UI does not label a price
  as an average or as a single bookmaker's (product owner decision, 2026-12-10).

### Delivery

- The import, and the match grid's use of its data, ship behind a feature flag, initially off
  ([ADR-004](004-platform-code-and-flag-delivery.md), "Feature flags end to end").

## Consequences

- Positive: the data path to the match grid opens with the data that already exists. A new source
  changes the collector and the import adapter, and no other code here; a new provider still needs
  its ADR.
- Positive: look-ahead stays a query rule on `availableAt`, for collected and archived data alike;
  the only exception is a fixture's own archived price at its kickoff, stated above.
- Negative: two repositories with two stacks, deployed separately, share one database. A change to
  the collector's tables can break the import; the adapter's validation makes it fail loudly
  rather than load bad data.
- Negative: a backtest of a past date can change after an import: a corrected or reloaded archive
  price is known at kickoff too, and an imported price keeps the collector's earlier
  `received_at`.
- Negative: archived prices are averages over several bookmakers, not prices one could bet at, so
  flat profit on them is approximate.
- Negative: no price collected before kickoff had been seen yet when this was written; the
  collected leagues had no upcoming fixtures.

## Enforcement

- `analytics-reviewer` checks every query that feeds analytics for `availableAt < asOf` and the
  pre-match price rule above.
- Integration tests, added with the import
  ([SMA-35](https://linear.app/smart-bet/issue/SMA-35)): an archived price is invisible as of a
  moment before its fixture's kickoff, visible to that fixture's own bet at kickoff, and visible to
  other records after it; a price received before kickoff is visible from its `receivedAt`. They run against a copy of the collector's table definitions kept
  in this repository and updated when the collector changes them.
- A repository test, added with the import adapter, fails when `odds_collector` appears outside
  that adapter, the test copy of the collector's table definitions and the grants in `infra/`.
- The runtime role's grants are in `infra/`, so a superuser connection is visible in review.
- Inside the collector: that repository's own review; nothing here checks it.
