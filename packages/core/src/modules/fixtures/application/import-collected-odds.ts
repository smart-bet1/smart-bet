import type { Logger } from "../../../platform/logger/index.ts";
import { priceAvailableAt, resultAvailableAt } from "../domain/availability.ts";

// Imports what the ingestion service collected into our own tables
// (docs/adr/011-odds-collector-ingestion.md, "Reading it here"). The source adapter reads and
// validates the collector's records; this use case decides when each one counts as known.

/** Names a fixture by one source: the source's names, not ours, mapped through aliases. */
export type CollectedFixture = {
  /** IDs the fixture has in other systems; any one that is already known finds our fixture. */
  refs: { source: string; externalId: string }[];
  /** The source whose names the championship and teams are, e.g. "primatips". */
  nameSource: string;
  championship: string;
  homeTeam: string;
  awayTeam: string;
  /** The latest kickoff the source gave. */
  kickoffAt: Date;
};

export type CollectedPrice = {
  market: string;
  line: string;
  outcome: string;
  /** Decimal odds as text, exactly as stored by the source. */
  price: string;
};

/** One validated, pre-match capture: a source page read at one moment. */
export type CollectedCapture = {
  captureId: bigint;
  /** Unique per capture; makes a second import of it a no-op. */
  sourceRecord: string;
  source: string;
  bookmaker: string | null;
  sourceUrl: string;
  receivedAt: Date;
  /** The kickoff this capture stated; availableAt uses the fixture's latest one. */
  kickoffAt: Date;
  fixture: CollectedFixture;
  prices: CollectedPrice[];
  result: { homeGoals: number; awayGoals: number } | null;
};

export type RejectedCapture = { captureId: bigint; reason: string; issues?: unknown };

export type CaptureBatch = {
  captures: CollectedCapture[];
  rejected: RejectedCapture[];
  /** The highest capture ID read, valid or not; null when nothing was left to read. */
  lastCaptureId: bigint | null;
};

export type CollectedOddsSource = {
  /** Captures with an ID above `afterCaptureId`, in ID order, at most `limit`. */
  read: (afterCaptureId: bigint, limit: number) => Promise<CaptureBatch>;
};

type Known = { source: string; sourceRecord: string; receivedAt: Date; availableAt: Date };
export type PriceRecord = CollectedPrice & Known & { bookmaker: string | null; sourceUrl: string };
export type ResultRecord = Known & { homeGoals: number; awayGoals: number };
export type CaptureRecords = {
  fixture: CollectedFixture;
  prices: PriceRecord[];
  result: ResultRecord | null;
};

export type ImportCounts = { fixtures: number; prices: number; results: number };

export type CollectedOddsStore = {
  /** The highest capture ID whose records are stored; 0 before the first import. */
  lastImportedCaptureId: () => Promise<bigint>;
  /** Stores fixtures, prices and results; records already stored are skipped. */
  save: (batch: CaptureRecords[], importedAt: Date) => Promise<ImportCounts>;
};

export type ImportSummary = ImportCounts & { captures: number; rejected: number };

export type ImportCollectedOddsDeps = {
  source: CollectedOddsSource;
  store: CollectedOddsStore;
  now: () => Date;
  log: Logger;
  batchSize?: number;
};

const DEFAULT_BATCH_SIZE = 500;

export function toRecords(capture: CollectedCapture): CaptureRecords {
  const { source, sourceRecord, receivedAt } = capture;
  // The fixture's latest kickoff, the one a moved kickoff recomputes availableAt from.
  const { kickoffAt } = capture.fixture;
  const prices = capture.prices.map((price) => ({
    ...price,
    source,
    bookmaker: capture.bookmaker,
    sourceRecord,
    sourceUrl: capture.sourceUrl,
    receivedAt,
    availableAt: priceAvailableAt(receivedAt, kickoffAt),
  }));
  const result = capture.result && {
    ...capture.result,
    source,
    sourceRecord,
    receivedAt,
    availableAt: resultAvailableAt(receivedAt, kickoffAt),
  };
  return { fixture: capture.fixture, prices, result };
}

/**
 * Imports every capture after the last one imported, batch by batch. Safe to run again or
 * concurrently: the store skips records it already has.
 */
export async function importCollectedOdds(deps: ImportCollectedOddsDeps): Promise<ImportSummary> {
  const { source, store, now, log } = deps;
  const batchSize = deps.batchSize ?? DEFAULT_BATCH_SIZE;
  const summary: ImportSummary = { captures: 0, rejected: 0, fixtures: 0, prices: 0, results: 0 };

  // Resumes from the stored records, so a crash costs at most one batch of repeated reads. Within
  // a run the cursor also passes rejected captures, which would otherwise be read forever.
  let after = await store.lastImportedCaptureId();
  for (;;) {
    const batch = await source.read(after, batchSize);
    if (batch.lastCaptureId === null) break;
    for (const { captureId, reason, issues } of batch.rejected)
      log.warn({ captureId: String(captureId), reason, issues }, "collected capture rejected");
    const counts = await store.save(batch.captures.map(toRecords), now());
    summary.captures += batch.captures.length;
    summary.rejected += batch.rejected.length;
    summary.fixtures += counts.fixtures;
    summary.prices += counts.prices;
    summary.results += counts.results;
    after = batch.lastCaptureId;
  }
  return summary;
}
