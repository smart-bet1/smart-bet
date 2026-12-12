/** Trim an ordered result that was fetched with one extra row to detect another page. */
export function takePage<T>(rows: readonly T[], limit: number) {
  return { items: rows.slice(0, limit), more: rows.length > limit };
}

/** Continue from the last returned row, never from the extra row. */
export function nextCursor<T>(
  rows: readonly T[],
  more: boolean,
  toCursor: (row: T) => string,
): string | null {
  const last = rows.at(-1);
  return more && last !== undefined ? toCursor(last) : null;
}
