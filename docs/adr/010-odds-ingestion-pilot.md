# ADR-010: PostgreSQL worker for the odds ingestion pilot

**Status:** Proposed
**Date:** 2026-12-08
**Deciders:** Smart Bet team

## Context

The SQLite research run validated individual web quotes. A background worker needs to resume
historical ingestion and keep the latest fixture dates refreshed. The production provider is
still open in [SMA-5](https://linear.app/smart-bet/issue/SMA-5).

## Options Considered

- A scheduled process that keeps its progress in a local file. It is straightforward to run on
  one machine and requires separate tracking and recovery when the process or host restarts.
- The existing pg-boss worker. PostgreSQL holds the queue, completed dates and ingested data.
  Job priority and retry behavior can be shared by every worker instance.

## Decision

- Use ordinary PostgreSQL 17+ and the existing pg-boss worker, as specified by
  [ADR-002](002-technology-stack.md). The pilot uses regular indexed tables for its limited
  competition coverage. Production odds partitioning remains governed by ADR-002.
- Enqueue the rolling 12 months before today in day chunks. A completed-day record skips
  finished work. Reconcile unfinished archive dates on startup and hourly. Refresh yesterday,
  today and tomorrow on startup and hourly, with higher priority than archive work. Both kinds
  share a provider concurrency limit.
- Use PrimaTips calendar and fixture HTML for a flag-gated ingestion pilot for the Premier League
  and 2. Bundesliga. Store published 1X2, totals, both teams to score and available double-chance
  selections. The source does not identify a bookmaker, an odds phase or a quote timestamp for
  these rows. Asian handicap is outside this adapter's coverage.
- An explicit archive date runs one day on a provider- and date-specific queue without scheduling
  hourly refresh. This is the pilot entry point for Odds History and Sgodds. Both adapters read
  completed Premier League listings and public match HTML. Odds History supplies Pinnacle 1X2,
  totals and Asian handicap. Sgodds supplies Singapore Pools prices for public markets, including
  both teams to score and first-half markets. Store closing prices with bookmaker and quote phase.
  Sgodds dates follow its Singapore calendar. Its archive lists dates and scores without a kickoff
  timestamp, so leave kickoff unset. Report cross-provider overlap after verifying fixture identity.
- Persist each fixture snapshot with its source URL, actual database receipt time, kickoff,
  known score and available prices. Preserve archive and refresh snapshots as observations.
  Keep historical archive imports out of past `asOf` queries using
  [ADR-003](003-architecture-principles.md#4-analytics-correctness).
- The pilot flag defaults to off and reads worker environment on startup. A production data feed
  and commercial storage and display rights require the provider decision in [SMA-5](https://linear.app/smart-bet/issue/SMA-5).

## Consequences

- The worker resumes after a restart without depending on SQLite or the API-Football quota.
- Availability and coverage depend on the source's archive and page format. HTML changes or
  incomplete jobs appear in job logs, and gaps in market coverage remain visible in the data.
  Corrections to dates outside the hourly refresh range require replay.

## Enforcement

Parser tests check fixture, market and clock mapping. Integration tests exercise historical
retries and refresh jobs with PostgreSQL and a deterministic provider.
