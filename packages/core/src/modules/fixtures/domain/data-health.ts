// Rules of the admin data health screen.

const DAY_MS = 86_400_000;

/** The UTC day `now` falls in, as [from, until): the admin area counts "today" in UTC. */
export function utcDayOf(now: Date): { from: Date; until: Date } {
  const from = new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS);
  return { from, until: new Date(from.getTime() + DAY_MS) };
}

/**
 * Imported data is stale when nothing has been imported yet, or the newest import is older than
 * `staleAfterSeconds` (strictly: exactly that old is still fresh).
 */
export function isStale(
  newestImportAt: Date | null,
  now: Date,
  staleAfterSeconds: number,
): boolean {
  if (newestImportAt === null) return true;
  return now.getTime() - newestImportAt.getTime() > staleAfterSeconds * 1000;
}
