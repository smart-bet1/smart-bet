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
   * Moves the fixture's kickoff and, in the same transaction, recomputes availableAt of its prices
   * and results from it. Refuses, changing nothing, when a result would precede the new kickoff.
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
