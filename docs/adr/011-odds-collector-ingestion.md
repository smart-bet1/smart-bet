# ADR-011: odds-collector ingests match and odds data, and archived pre-match odds count as known at kickoff

**Status:** Proposed
**Date:** 2026-12-10
**Deciders:** Artsiom (Smart Bet team)

Amends [ADR-002](002-technology-stack.md):

- "Decision" and "Enforcement": the stack and its checks bind this repository only; the ingestion
  service below keeps its own stack;
- "Consequences": the odds price table starts unpartitioned (see "Storage" below).

Amends [ADR-003](003-architecture-principles.md):

- section 1 "Shape of the System": this ADR is the one "a split needs"; a second deployable lives
  outside this repository, and the database is no longer owned by the backend alone;
- section 3 "Data": the collector's tables are not in the Prisma schema; for imported records,
  "provider" means the original source, and "time received" means the collector's;
- section 4 "Analytics Correctness": visibility is decided by `availableAt`, not `receivedAt`;
  the provider's kickoff time counts for pre-match prices; corrections to archived prices apply to
  past dates; fixtures, teams and championships are not filtered by `asOf`;
- section 6 "Background Work" and section 7 "External Data Providers": fetching from external
  sources and ownership of the canonical match data belong to the collector.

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

The import in [SMA-128](https://linear.app/smart-bet/issue/SMA-128) copies collector captures into
the canonical tables introduced by [SMA-35](https://linear.app/smart-bet/issue/SMA-35). It also
checks provider hosts, so adding a source requires a change in both repositories. [SMA-146](https://linear.app/smart-bet/issue/SMA-146)
moves canonical data ownership to the collector and gives Smart Bet one read contract.

Archive availability still needs a rule. The receipt time of a file loaded today is today's time,
while its pre-match prices need to be visible when backtesting past fixtures.

The product compares upcoming fixtures' pre-match odds with past matches, so history must be
pre-match too.

## Options Considered

**Where ingestion lives**

| Option | Trade-offs |
|---|---|
| Move the collector into `apps/worker` now | One codebase and stack. Rewrites a working service before the provider is chosen. |
| Read raw captures from Smart Bet | One data store. Smart Bet would resolve provider identities and availability for every search. |
| Keep the scheduled import into Smart Bet | Keeps the current consumer and adds a second copy to maintain. New sources require a change in each repository. |
| **Collector-owned canonical data and a versioned PostgreSQL read schema** | Retains a queryable model with stable IDs and availability timestamps. Requires a staged transfer of table ownership and an explicit schema contract. |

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
- The collector owns raw captures in `odds_collector`, its job queue in `odds_collector_jobs`,
  and normalized sports data in `odds_data`. It owns the schema changes, provider mapping and
  validation. Smart Bet owns its application data and analytics.
- This ADR chooses no provider. Record the sources whose data reaches users in their own decision
  ([SMA-5](https://linear.app/smart-bet/issue/SMA-5)).

### Reading it here

- Smart Bet reads the collector-owned PostgreSQL schema `odds_read_v1`. Its views expose
  championships, teams, fixtures, odds prices and results using the existing canonical identifiers
  and types. Capture processing status is available for admin data health during the transition.
- Each price or result exposes its source, source record, source URL, receipt time and availability
  time. Prices expose the bookmaker when known. Every published source has a unique, non-null
  priority that the application uses in both record selection and SQL filters. During the
  rollback window the legacy reader must also be able to read any newly published source.
- Only a backend infrastructure adapter knows the schema. The Smart Bet runtime role receives
  `USAGE` on the schema and `SELECT` on its views. The collector role owns the schema and writes
  its backing relations. Incompatible read changes require a new version.
- During the transition the views reference the original canonical tables. Transfer those tables,
  the provider aliases, fixture references and capture processing state in place to preserve IDs
  in saved filters and cursors. Keep one active writer. Stop the Smart Bet importer before
  transferring writes, then start the collector writer. Revoke the Smart Bet role's existing
  backing table and sequence privileges at transfer, and verify that the deployed runtime uses
  the non-superuser consumer role. Move the triggers and routines with their tables and qualify
  their storage references. Roll back by restoring legacy relation names, ownership and the
  previous writer's privileges on the same rows.

### When a record counts as known

- Every canonical price and result has an `availableAt`, the moment it became known. A record is
  visible as of `asOf` only if `availableAt < asOf`.
- A pre-match price: `availableAt` is the earlier of its `receivedAt` and the fixture's kickoff.
  A price received before kickoff is known from then; one received later, like the whole archive,
  is known at kickoff.
- A result is the final score of regular time: 90 minutes plus stoppage time, without extra
  time or penalties (product owner decision, 2026-12-10). It is known from when it was received, and at the latest 3 hours
  after kickoff: `availableAt` is the earlier of its `receivedAt` and kickoff + 3 hours. A result
  received at or before kickoff is rejected. When a fixture has several results, the same order
  as for prices decides (product owner decision, 2026-12-10).
- When a fixture's kickoff changes, `availableAt` of its prices and results is recomputed from the
  new kickoff.
- The database sets `availableAt` from the fixture's current kickoff, with triggers on the price,
  result and fixture tables, so no writer stores a value of its own.
- Fixtures, teams and championships are not filtered by `asOf`; a fixture carries its latest known
  kickoff.

### Which price a match shows

- Upcoming fixtures and history use the same kind of price: pre-match. For each market, line and
  outcome of a fixture, the match grid and twins use its latest pre-match price available as of
  `asOf`.
- Among prices for one market, line and outcome, the latest `availableAt` wins; on a tie, one fixed
  source order decides, then the latest `receivedAt`, then the smallest record ID. The source
  order is PrimaTips first, then
  Odds History (product owner decision, 2026-12-10). Set an explicit position for each additional
  source before publishing its data.
- A backtest decides each fixture at its kickoff, at its latest pre-match price: the fixture's own
  prices count as known then (`availableAt` ≤ kickoff), and other records only if their
  `availableAt` is before it. Earlier bet moments, such as a time-to-kickoff filter, apply only to
  prices collected before kickoff, and are defined when backtests are built.
- CLV and odds movement are not computed from archived prices: each has one price per outcome.
- Each stored price keeps its source and, if known, its bookmaker. The UI does not label a price
  as an average or as a single bookmaker's (product owner decision, 2026-12-10).

### Storage

- [ADR-002](002-technology-stack.md), "Consequences", partitions the odds snapshot table by time
  from the start. `odds_price` starts unpartitioned instead: a partitioned table needs the
  partition key in every unique key, which breaks the source-record key the import is idempotent
  on, and the current volume is tens of thousands of rows. A new ADR revisits partitioning before
  a move to TimescaleDB, or when volume demands it.

### Delivery

- Introduce the contract reader behind a separate flag, initially off
  ([ADR-004](004-platform-code-and-flag-delivery.md), "Feature flags end to end").
- With the existing importer still active, test the enabled reader on dev and compare both paths
  at the same `asOf`. Include fixtures, filters, selected prices, results, analytics and data health.
  Complete that comparison before transferring writes or retiring the importer.
- After an approved transfer, confirm a new collector capture reaches Smart Bet with the legacy
  importer stopped and verify rollback. Then remove the old importer.

## Consequences

- Positive: provider format changes stay in the collector. Smart Bet depends on the versioned
  read schema and keeps its current fixture and filter IDs.
- Positive: look-ahead stays a query rule on `availableAt`, for collected and archived data alike;
  the only exception is a fixture's own archived price at its kickoff, stated above.
- Negative: two independently deployed repositories coordinate PostgreSQL permissions and
  contract versions. Transferring ownership needs an ordered cutover.
- Negative: a backtest of a past date can change after an import: a corrected or reloaded archive
  price is known at kickoff too, and an imported price keeps the collector's earlier
  `received_at`.
- Negative: the latest `availableAt` wins before the source order, so an archived price, known at
  kickoff, replaces a price collected before kickoff for the same market, line and outcome. Today
  the sources share no market (PrimaTips: 1X2, totals, both teams to score, double chance; Odds
  History: Asian handicap 0), so the source order decides nothing yet.
- Negative: a late correction of a result counts as known from kickoff + 3 hours, before it was
  actually received.
- Negative: archived prices are averages over several bookmakers, not prices one could bet at, so
  flat profit on them is approximate.

## Enforcement

- `analytics-reviewer` checks every query that feeds analytics for `availableAt < asOf` and the
  pre-match price rule above.
- Store integration tests, added with the canonical tables
  ([SMA-35](https://linear.app/smart-bet/issue/SMA-35)): an archived price is invisible as of a
  moment before its fixture's kickoff, visible to that fixture's own bet at kickoff, and visible
  to other fixtures' bets after it; a price received before kickoff is visible from its
  `receivedAt`; a result follows its own rule and the choice order.
- Contract integration tests check the consumer's permissions, stable identifiers and equivalent
  query results at the same `asOf`. Collector integration tests check normalization, replays and
  changes to kickoff.
- The repository boundary check confines access to collector schemas to the appropriate
  infrastructure adapters and database grants. Keep the existing import checks through cutover.
