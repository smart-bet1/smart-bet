import type { Logger } from "../../../platform/logger/index.ts";

// Imports what the ingestion service collected into our own tables
// (docs/adr/011-odds-collector-ingestion.md, "Reading it here"). The source adapter reads and
// validates the collector's records; the database sets when each one counts as known, from the
// fixture's kickoff.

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
  /** The kickoff this capture stated; availableAt follows the fixture's latest one. */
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

type Imported = { source: string; sourceRecord: string; sourceUrl: string; receivedAt: Date };
export type PriceRecord = CollectedPrice & Imported & { bookmaker: string | null };
export type ResultRecord = Imported & { homeGoals: number; awayGoals: number };
export type CaptureRecords = {
  captureId: bigint;
  fixture: CollectedFixture;
  prices: PriceRecord[];
  result: ResultRecord | null;
};

export type ImportCounts = { fixtures: number; prices: number; results: number };

export type CollectedOddsStore = {
  /** The highest capture ID whose records are stored; 0 before the first import. */
  lastImportedCaptureId: () => Promise<bigint>;
  /**
   * Stores fixtures, prices and results; records already stored are skipped. Returns the
   * captures it refused, having stored nothing of them, with the rest of the batch saved.
   */
  save: (
    batch: CaptureRecords[],
    importedAt: Date,
  ) => Promise<ImportCounts & { rejected: RejectedCapture[] }>;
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
  const imported = {
    source: capture.source,
    sourceRecord: capture.sourceRecord,
    sourceUrl: capture.sourceUrl,
    receivedAt: capture.receivedAt,
  };
  const prices = capture.prices.map((price) => ({
    ...price,
    ...imported,
    bookmaker: capture.bookmaker,
  }));
  const result = capture.result && { ...capture.result, ...imported };
  return { captureId: capture.captureId, fixture: capture.fixture, prices, result };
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
    const counts = await store.save(batch.captures.map(toRecords), now());
    const rejected = [...batch.rejected, ...counts.rejected];
    for (const { captureId, reason, issues } of rejected)
      log.warn({ captureId: String(captureId), reason, issues }, "collected capture rejected");
    summary.captures += batch.captures.length - counts.rejected.length;
    summary.rejected += rejected.length;
    summary.fixtures += counts.fixtures;
    summary.prices += counts.prices;
    summary.results += counts.results;
    after = batch.lastCaptureId;
  }
  return summary;
}
