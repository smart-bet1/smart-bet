import { takePage } from "../../../platform/pagination/index.ts";
import { normalizeEmail } from "../domain/invite.ts";
import type { AuditCursor, AuditListing, AuditLog, AuditParty } from "./ports.ts";

const DAY_MS = 86_400_000;

/** Filters as the admin typed them: days as `YYYY-MM-DD` in UTC, both ends inclusive. */
export type AuditSearch = {
  action?: string | undefined;
  actor?: string | undefined;
  target?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
};

const startOfDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

// IDs are case-sensitive and emails are stored normalized, so the text is tried as both.
const party = (text: string | undefined): AuditParty | undefined =>
  text === undefined ? undefined : { id: text, email: normalizeEmail(text) };

/**
 * Admin use case: one page of the audit log, newest first, and whether more follow. Asks for one
 * record more than the page holds to know. Read-only: the log is append-only.
 */
export async function listAudit(
  deps: { log: AuditLog },
  page: { search: AuditSearch; cursor?: AuditCursor | undefined; limit: number },
): Promise<{ records: AuditListing[]; more: boolean }> {
  const { search } = page;
  const rows = await deps.log.list({
    filter: {
      action: search.action,
      actor: party(search.actor),
      target: party(search.target),
      from: search.from === undefined ? undefined : startOfDay(search.from),
      // The whole last day counts: the range ends where the next day starts.
      until:
        search.to === undefined ? undefined : new Date(startOfDay(search.to).getTime() + DAY_MS),
    },
    cursor: page.cursor,
    limit: page.limit + 1,
  });
  const { items: records, more } = takePage(rows, page.limit);
  return { records, more };
}
