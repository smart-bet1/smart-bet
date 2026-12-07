import type { FeedbackDraft, FeedbackFilters } from "@smart-bet/contracts";

// The context attached to feedback: the page with its query and filter state, the theme and the
// time. Secrets in the query are dropped by the shared schema on the way, in web and in the API.

/** Query parameters as filter state: one value as a string, repeated ones as a list. */
export function filtersFromSearch(search: string): FeedbackFilters {
  const filters: Record<string, string | string[]> = {};
  for (const [name, value] of new URLSearchParams(search)) {
    const previous = filters[name];
    filters[name] =
      previous === undefined
        ? value
        : [...(Array.isArray(previous) ? previous : [previous]), value];
  }
  return filters;
}

type Page = {
  pathname: string;
  search: string;
  dark: boolean;
  /** What the page reported through useFeedbackFilters; its query otherwise. */
  filters: FeedbackFilters | null;
  now: Date;
};

export const feedbackContext = (page: Page): FeedbackDraft["context"] => ({
  url: page.pathname + page.search,
  // Through JSON, so what a page reported loses undefined values and anything JSON cannot hold.
  filters: page.filters ? JSON.parse(JSON.stringify(page.filters)) : filtersFromSearch(page.search),
  theme: page.dark ? "dark" : "light",
  clientTime: page.now.toISOString(),
});
