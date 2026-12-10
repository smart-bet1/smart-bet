import type { Decimal } from "decimal.js";

// Interfaces this module's use cases need; infrastructure/ implements them.

/**
 * What an analytical read may see (docs/adr/011-odds-collector-ingestion.md, "When a record counts
 * as known" and "Which price a match shows"):
 * - `asOf`: records with availableAt strictly before `asOf`;
 * - `betOn`: a backtest bet on that fixture, decided at its kickoff. Its own pre-match prices
 *   count with availableAt at or before kickoff; every other record only with availableAt
 *   strictly before it.
 */
export type Visibility = { asOf: Date } | { betOn: { fixtureId: string } };

/** A pre-match price of one outcome, as stored. The price is exact, never a JS number. */
export type KnownPrice = {
  fixtureId: string;
  market: string;
  line: string;
  outcome: string;
  price: Decimal;
  source: string;
  /** Null for an average over several bookmakers. */
  bookmaker: string | null;
  receivedAt: Date;
  availableAt: Date;
};

/** A full-time score as one source reported it. */
export type KnownResult = {
  fixtureId: string;
  homeGoals: number;
  awayGoals: number;
  source: string;
  receivedAt: Date;
  availableAt: Date;
};

export type FixtureRecords = {
  /**
   * Moves the fixture's kickoff; the database recomputes availableAt of its prices and results in
   * the same statement, and refuses, changing nothing, when a result would not be after it.
   */
  moveKickoff: (fixtureId: string, kickoffAt: Date) => Promise<void>;
  /**
   * The price shown for each market, line and outcome of the given fixtures, among the prices
   * visible: the choice rule in domain/record-choice.ts.
   */
  shownPrices: (fixtureIds: readonly string[], visibility: Visibility) => Promise<KnownPrice[]>;
  /**
   * The result shown for each of the given fixtures that has one visible: the same choice rule as
   * for prices, so a later correction replaces the result it corrects.
   */
  shownResults: (fixtureIds: readonly string[], visibility: Visibility) => Promise<KnownResult[]>;
};

// --- Data health (admin) ---

/** What the tables hold; "today" is [from, until). */
export type TableCounts = {
  fixtures: number;
  prices: number;
  results: number;
  fixturesToday: number;
  resultsToday: number;
};

export type OutcomeCounts = { imported: number; rejected: number };

/** A capture the import refused, from its log. */
export type CaptureRefusalRow = {
  captureId: bigint;
  at: Date;
  reason: string;
  retryable: boolean;
  issues: unknown;
};

export type ImportLog = {
  today: OutcomeCounts;
  total: OutcomeCounts;
  /** Newest first. */
  latestRefusals: CaptureRefusalRow[];
  /** When the newest imported (not refused) capture was handled; null when none was. */
  newestImportAt: Date | null;
};

export type DataHealthStore = {
  counts: (today: { from: Date; until: Date }) => Promise<TableCounts>;
  importLog: (today: { from: Date; until: Date }, refusalsLimit: number) => Promise<ImportLog>;
};

/** A data job's state in the job queue. */
export type DataJobState = {
  /** The queue name. */
  name: string;
  /** The queue exists: a worker has created it. */
  registered: boolean;
  lastSuccess: { at: Date; durationMs: number | null } | null;
  /** The latest job that failed for good, after its retries. */
  lastFailure: { at: Date; durationMs: number | null; error: string } | null;
  /** The next occurrence of the queue's schedules after `now`; null without one. */
  nextRunAt: Date | null;
};

export type DataJobStates = {
  /** The state of every data job, in a fixed order. */
  read: (now: Date) => Promise<DataJobState[]>;
};
