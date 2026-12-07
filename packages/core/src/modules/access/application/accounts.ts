import type { AccountCursor, AccountDirectory, AccountEntry } from "./ports.ts";

/**
 * Admin use case: one page of accounts and pending invites, newest first, and whether more
 * follow. Asks for one entry more than the page holds to know.
 */
export async function listAccounts(
  deps: { directory: AccountDirectory },
  page: { cursor?: AccountCursor | undefined; limit: number },
): Promise<{ entries: AccountEntry[]; more: boolean }> {
  const rows = await deps.directory.list({ cursor: page.cursor, limit: page.limit + 1 });
  return { entries: rows.slice(0, page.limit), more: rows.length > page.limit };
}
