// Which price a match shows, and which result (docs/adr/011-odds-collector-ingestion.md): among
// competing records, the latest availableAt wins; on a tie, SOURCE_ORDER decides, then the latest
// receivedAt. A later correction therefore replaces the record it corrects once it is visible.

// infrastructure/prisma-match-grid.ts mirrors this rule in SQL for the grid's odds filter, which
// must run before a page is cut; a change here changes that ORDER BY too.

/** Sources in the order that decides between records tied on availableAt (product owner). */
export const SOURCE_ORDER = [
  "primatips",
  "odds_history",
  "asian_odds_portal",
  "football_charts",
  "vigarchive",
] as const;

type RecordCandidate = {
  availableAt: Date;
  source: string;
  receivedAt: Date;
  sourcePriority?: number | null;
};

/** One fixture's market, line and outcome: the prices that compete with each other. */
type PriceKey = { fixtureId: string; market: string; line: string; outcome: string };

function sourceRank({ source, sourcePriority }: RecordCandidate): number {
  const rank =
    sourcePriority === undefined
      ? (SOURCE_ORDER as readonly string[]).indexOf(source)
      : sourcePriority;
  if (rank === null || !Number.isSafeInteger(rank) || (sourcePriority === undefined && rank === -1))
    throw new Error(`Source "${source}" has no place in SOURCE_ORDER`);
  return rank;
}

/** Negative when `a` is shown over `b`, positive when `b` is, zero on a full tie. */
function compareRecords(a: RecordCandidate, b: RecordCandidate): number {
  return (
    b.availableAt.getTime() - a.availableAt.getTime() ||
    sourceRank(a) - sourceRank(b) ||
    b.receivedAt.getTime() - a.receivedAt.getTime()
  );
}

/** The record shown among competing ones; on a full tie, the first given. */
export function chooseRecord<T extends RecordCandidate>(records: readonly T[]): T | undefined {
  let chosen: T | undefined;
  for (const record of records) {
    sourceRank(record);
    if (!chosen || compareRecords(record, chosen) < 0) chosen = record;
  }
  return chosen;
}

function chooseByGroup<T extends RecordCandidate>(
  records: readonly T[],
  keyOf: (record: T) => string,
): T[] {
  const groups = new Map<string, T[]>();
  for (const record of records) {
    const key = keyOf(record);
    const group = groups.get(key);
    if (group) group.push(record);
    else groups.set(key, [record]);
  }
  return [...groups.values()].flatMap((group) => chooseRecord(group) ?? []);
}

/** The price shown for each fixture, market, line and outcome present, in first-seen order. */
export const chooseShownPrices = <T extends RecordCandidate & PriceKey>(
  prices: readonly T[],
): T[] => chooseByGroup(prices, (p) => JSON.stringify([p.fixtureId, p.market, p.line, p.outcome]));

/** The result shown for each fixture present, in first-seen order. */
export const chooseShownResults = <T extends RecordCandidate & { fixtureId: string }>(
  results: readonly T[],
): T[] => chooseByGroup(results, (r) => r.fixtureId);
