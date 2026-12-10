import type { Logger } from "../../../platform/logger/index.ts";

// Imports what the ingestion service collected into our own tables
// (docs/adr/011-odds-collector-ingestion.md, "Reading it here"). The source adapter reads and
// validates the collector's records; the database sets when each one counts as known, from the
// fixture's kickoff.

export type FixtureRef = { source: string; externalId: string };

/** Names a fixture by one source: the source's names, not ours, mapped through aliases. */
export type CollectedFixture = {
  /** IDs the fixture has in other systems; the first one identifies it within a batch. */
  refs: [FixtureRef, ...FixtureRef[]];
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
  fixture: CollectedFixture;
  prices: CollectedPrice[];
  result: { homeGoals: number; awayGoals: number } | null;
};

export type RejectedCapture = {
  captureId: bigint;
  reason: string;
  /** Its cause can go away, so the next run reads the capture again. */
  retryable: boolean;
  /** "error" when someone has to look at it. */
  level?: "error";
  /** Groups retryable rejections in the run's log beside their reason, e.g. the competition. */
  group?: string;
  issues?: unknown;
};

/** A price left out of an imported capture: a market, outcome or line the import does not take. */
export type DroppedPrice = { captureId: bigint; reason: string; issues?: unknown };

export type CaptureBatch = {
  captures: CollectedCapture[];
  rejected: RejectedCapture[];
  dropped: DroppedPrice[];
  /** The highest capture ID read, valid or not; null when nothing was left to read. */
  lastCaptureId: bigint | null;
};

export type CollectedOddsSource = {
  /**
   * Captures not handled yet, or rejected as retryable, with an ID above `afterCaptureId`, in ID
   * order, at most `limit`.
   */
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

export type SaveOutcome = ImportCounts & {
  /** Captures the store refused, having stored nothing of them. */
  rejected: RejectedCapture[];
  /** Championships and teams it created, by the source's name. */
  created: { championships: string[]; teams: string[] };
};

export type CollectedOddsStore = {
  /**
   * In one transaction: stores fixtures, prices and results (records already stored are
   * skipped), and records every capture of the batch as imported or rejected.
   */
  save: (
    batch: CaptureRecords[],
    rejected: RejectedCapture[],
    importedAt: Date,
  ) => Promise<SaveOutcome>;
};

export type ImportSummary = ImportCounts & {
  captures: number;
  rejected: number;
  championships: number;
  teams: number;
};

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

function logRejected(log: Logger, rejected: RejectedCapture) {
  const { captureId, reason, retryable, issues } = rejected;
  const line = { captureId: String(captureId), reason, retryable, issues };
  if (rejected.level === "error") log.error(line, "collected capture rejected");
  else log.warn(line, "collected capture rejected");
}

const SAMPLE_SIZE = 5;

/**
 * Retryable rejections come back every run, so the run logs one line per reason and group, with
 * a count and a few capture IDs; the import log keeps a row for each capture.
 */
function logRetryable(log: Logger, rejected: RejectedCapture[]) {
  const groups = new Map<string, RejectedCapture[]>();
  for (const capture of rejected) {
    const key = `${capture.reason}\u0000${capture.group ?? ""}`;
    const list = groups.get(key);
    if (list) list.push(capture);
    else groups.set(key, [capture]);
  }
  for (const captures of groups.values()) {
    const [first] = captures as [RejectedCapture, ...RejectedCapture[]];
    const line = {
      reason: first.reason,
      group: first.group,
      count: captures.length,
      sampleCaptureIds: captures.slice(0, SAMPLE_SIZE).map((c) => String(c.captureId)),
      issues: first.issues,
    };
    if (captures.some((c) => c.level === "error")) log.error(line, "collected captures held back");
    else log.warn(line, "collected captures held back");
  }
}

/**
 * Imports every capture not handled yet, batch by batch. Safe to run again or concurrently: the
 * store skips records it already has.
 */
export async function importCollectedOdds(deps: ImportCollectedOddsDeps): Promise<ImportSummary> {
  const { source, store, now, log } = deps;
  const batchSize = deps.batchSize ?? DEFAULT_BATCH_SIZE;
  const summary: ImportSummary = {
    captures: 0,
    rejected: 0,
    fixtures: 0,
    prices: 0,
    results: 0,
    championships: 0,
    teams: 0,
  };

  // The import log, not a high-water mark, says what is done; the cursor only moves this run past
  // captures it has read, retryable rejections included.
  const retryable: RejectedCapture[] = [];
  let after = 0n;
  for (;;) {
    const batch = await source.read(after, batchSize);
    if (batch.lastCaptureId === null) break;
    const saved = await store.save(batch.captures.map(toRecords), batch.rejected, now());
    const rejected = [...batch.rejected, ...saved.rejected];
    for (const capture of rejected)
      if (capture.retryable) retryable.push(capture);
      else logRejected(log, capture);
    for (const { captureId, reason, issues } of batch.dropped)
      log.warn({ captureId: String(captureId), reason, issues }, "collected price dropped");
    for (const name of saved.created.championships) log.info({ name }, "championship created");
    for (const name of saved.created.teams) log.info({ name }, "team created");
    summary.captures += batch.captures.length - saved.rejected.length;
    summary.rejected += rejected.length;
    summary.fixtures += saved.fixtures;
    summary.prices += saved.prices;
    summary.results += saved.results;
    summary.championships += saved.created.championships.length;
    summary.teams += saved.created.teams.length;
    after = batch.lastCaptureId;
  }
  logRetryable(log, retryable);
  return summary;
}
