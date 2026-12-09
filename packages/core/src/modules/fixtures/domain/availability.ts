// When a price or result counts as known (docs/adr/011-odds-collector-ingestion.md, "When a record
// counts as known"). Analytics see a record as of `asOf` only if its availableAt is before it.
// Both derive from the fixture's current kickoff. The database applies the same rules in triggers
// (migration 20261209225512_fixtures_available_at_triggers); change both together.

/** How long after kickoff a match counts as finished, for a result received after the match. */
const RESULT_KNOWN_AFTER_KICKOFF_MS = 3 * 60 * 60 * 1000;

const earlier = (a: Date, b: Date) => (a.getTime() <= b.getTime() ? a : b);

/** A pre-match price is known from when it was received, and by kickoff at the latest. */
export function priceAvailableAt(receivedAt: Date, kickoffAt: Date): Date {
  return earlier(receivedAt, kickoffAt);
}

/** The latest moment a result of a match kicking off at `kickoffAt` counts as known. */
function resultKnownBy(kickoffAt: Date): Date {
  return new Date(kickoffAt.getTime() + RESULT_KNOWN_AFTER_KICKOFF_MS);
}

/**
 * A result is the final score: known from when it was received, and at the latest once the match
 * could have ended. One received at or before kickoff cannot be a final score and is refused.
 */
export function resultAvailableAt(receivedAt: Date, kickoffAt: Date): Date {
  if (receivedAt.getTime() <= kickoffAt.getTime())
    throw new Error(
      `A result received at ${receivedAt.toISOString()} is not after its kickoff ${kickoffAt.toISOString()}`,
    );
  return earlier(receivedAt, resultKnownBy(kickoffAt));
}
