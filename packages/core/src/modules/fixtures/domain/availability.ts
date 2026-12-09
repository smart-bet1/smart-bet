// When a price or result counts as known (docs/adr/011-odds-collector-ingestion.md, "When a record
// counts as known"). Analytics see a record as of `asOf` only if its availableAt is before it.

/** How long after kickoff a match counts as finished, for a result received after the match. */
export const RESULT_KNOWN_AFTER_KICKOFF_MS = 3 * 60 * 60 * 1000;

const earlier = (a: Date, b: Date) => (a.getTime() <= b.getTime() ? a : b);

/** A pre-match price is known from when it was received, and by kickoff at the latest. */
export function priceAvailableAt(receivedAt: Date, kickoffAt: Date): Date {
  return earlier(receivedAt, kickoffAt);
}

/**
 * A result is known from when it was received, and at the latest once the match could have
 * ended.
 */
export function resultAvailableAt(receivedAt: Date, kickoffAt: Date): Date {
  return earlier(receivedAt, new Date(kickoffAt.getTime() + RESULT_KNOWN_AFTER_KICKOFF_MS));
}

/** Sources in the order that decides between prices tied on availableAt. */
export const SOURCE_ORDER = ["primatips", "odds_history"] as const;
