import { type FeedbackStatus, isFeedbackPagePath } from "@smart-bet/contracts";
import type { FeedbackCursor, FeedbackFilter, FeedbackListing, FeedbackStore } from "./ports.ts";

// The admin feedback inbox: reading reports and moving them between statuses.

export type InboxDeps = { store: FeedbackStore; webOrigin: string };

/** A report with the link that opens the reported page in the web app. */
export type FeedbackReport = FeedbackListing & { webUrl: string | null };

/**
 * The stored URL on the web origin, or null. The stored value came from a browser, so it is
 * checked again here: only a path on the web origin becomes a link, never another host.
 */
export function webLinkOf(webOrigin: string, url: string): string | null {
  if (!isFeedbackPagePath(url)) return null;
  try {
    const origin = new URL(webOrigin).origin;
    const link = new URL(url, origin);
    return link.origin === origin ? link.href : null;
  } catch {
    return null;
  }
}

const withLink =
  (webOrigin: string) =>
  (listing: FeedbackListing): FeedbackReport => ({
    ...listing,
    webUrl: webLinkOf(webOrigin, listing.url),
  });

/**
 * Admin use case: one page of reports, newest first, and whether more follow. Asks for one report
 * more than the page holds to know.
 */
export async function listFeedback(
  deps: InboxDeps,
  page: { filter: FeedbackFilter; cursor?: FeedbackCursor | undefined; limit: number },
): Promise<{ reports: FeedbackReport[]; more: boolean }> {
  const rows = await deps.store.list({ ...page, limit: page.limit + 1 });
  return {
    reports: rows.slice(0, page.limit).map(withLink(deps.webOrigin)),
    more: rows.length > page.limit,
  };
}

/** Admin use case: one report; null when none has this ID. */
export async function getFeedback(deps: InboxDeps, id: string): Promise<FeedbackReport | null> {
  const found = await deps.store.findById(id);
  return found && withLink(deps.webOrigin)(found);
}

export type FeedbackStatusProblem = "notFound" | "unchanged" | "conflict";

export class FeedbackStatusRefused extends Error {
  override name = "FeedbackStatusRefused";
  readonly problem: FeedbackStatusProblem;
  constructor(problem: FeedbackStatusProblem) {
    super(
      {
        notFound: "No feedback report has this ID",
        unchanged: "The report already has this status",
        conflict: "The report's status changed since it was read; read it again",
      }[problem],
    );
    this.problem = problem;
  }
}

/**
 * Admin use case: moves a report from the status the admin saw (`from`) to another, in any
 * direction, with an audit record in the same transaction. Throws FeedbackStatusRefused, writing
 * nothing, when the report does not exist, already has the status, or is no longer at `from`.
 */
export async function changeFeedbackStatus(
  deps: Pick<InboxDeps, "store">,
  input: { id: string; from: FeedbackStatus; status: FeedbackStatus; actorId: string },
): Promise<{ id: string; status: FeedbackStatus }> {
  const report = await deps.store.findById(input.id);
  if (!report) throw new FeedbackStatusRefused("notFound");
  if (report.status === input.status) throw new FeedbackStatusRefused("unchanged");
  // The admin decided on a page that showed `from`; a change since then makes it stale.
  if (report.status !== input.from) throw new FeedbackStatusRefused("conflict");
  const changed = await deps.store.setStatus(report.id, input.from, input.status, {
    actorId: input.actorId,
    action: "feedback.status_changed",
    targetType: "feedback",
    targetId: report.id,
    before: { status: input.from },
    after: { status: input.status },
  });
  if (!changed) throw new FeedbackStatusRefused("conflict");
  return { id: report.id, status: input.status };
}
