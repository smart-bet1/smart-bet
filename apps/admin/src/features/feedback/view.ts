import {
  type FeedbackCategoryFilter,
  type FeedbackReport,
  type FeedbackStatus,
  feedbackCategoryFilters,
  feedbackStatuses,
} from "@smart-bet/contracts";
import type { FeedbackErrorKey, FeedbackSearch, StatusResult } from "./api.ts";

// What the feedback screens show, apart from how it is drawn. Pure, so every rule is unit-tested.

const SEARCH_KEYS = ["cursor", "status", "category"] as const;

/** The search in the page's query: single, non-empty values only. */
export function feedbackSearchFrom(
  params: Readonly<Record<string, string | string[] | undefined>>,
): FeedbackSearch {
  const search: FeedbackSearch = {};
  for (const key of SEARCH_KEYS) {
    const value = params[key];
    if (typeof value === "string" && value.trim() !== "") search[key] = value.trim();
  }
  return search;
}

/** The search without its page: the filters a page link keeps. */
export function filtersOf(search: FeedbackSearch): Omit<FeedbackSearch, "cursor"> {
  const { cursor: _page, ...filters } = search;
  return filters;
}

export const isFeedbackStatus = (value: unknown): value is FeedbackStatus =>
  (feedbackStatuses as readonly unknown[]).includes(value);

export const isCategoryFilter = (value: unknown): value is FeedbackCategoryFilter =>
  (feedbackCategoryFilters as readonly unknown[]).includes(value);

/** The category as the inbox names it: reports sent without one are `none`. */
export const categoryOf = (report: FeedbackReport): FeedbackCategoryFilter =>
  report.category ?? "none";

/** Who sent it: their email while the account exists, otherwise the raw ID. */
export function authorOf(report: FeedbackReport): { kind: "account" | "gone"; name: string } {
  const { id, email } = report.author;
  return email === null ? { kind: "gone", name: id } : { kind: "account", name: email };
}

const EXCERPT_LENGTH = 140;

/** The start of the text, on one line, for the grid. */
export function excerptOf(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > EXCERPT_LENGTH ? `${line.slice(0, EXCERPT_LENGTH - 1)}…` : line;
}

/**
 * The link to the reported page, as the API built it on the web origin; null unless it is an
 * http(s) URL. Checked again here, so a wrong answer can never become a script link.
 */
export function pageLinkOf(report: FeedbackReport): string | null {
  const { webUrl } = report.context;
  if (webUrl === null) return null;
  try {
    const { protocol } = new URL(webUrl);
    return protocol === "https:" || protocol === "http:" ? webUrl : null;
  } catch {
    return null;
  }
}

/** The filter state as indented JSON, as stored. */
export const filtersText = (report: FeedbackReport): string =>
  JSON.stringify(report.context.filters, null, 2);

/** Statuses the report can be moved to: every one but its own, in their usual order. */
export const nextStatuses = (current: FeedbackStatus): FeedbackStatus[] =>
  feedbackStatuses.filter((status) => status !== current);

// Refusals that mean the page is out of date (someone else changed the report): it is read
// again. Anything else leaves it as it is.
const STALE: ReadonlySet<FeedbackErrorKey> = new Set([
  "statusUnchanged",
  "statusConflict",
  "notFound",
]);

/** Whether the report should be read again after this answer to a status change. */
export const refreshesAfter = (result: StatusResult): boolean =>
  result.ok || STALE.has(result.error);
