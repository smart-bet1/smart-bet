"use client";

import type { FeedbackFilters } from "@smart-bet/contracts";
import { useEffect } from "react";

// A page with filters tells the feedback dialog what they are set to, so a report carries the
// tester's exact view. Shared code, not part of features/feedback: any feature's page may call it.

let current: FeedbackFilters | null = null;

/** Call in a page's client component with its current filter state. */
export function useFeedbackFilters(filters: FeedbackFilters): void {
  useEffect(() => {
    current = filters;
    return () => {
      if (current === filters) current = null;
    };
  }, [filters]);
}

/** The filter state the shown page reported, or null when it reported none. */
export const reportedFeedbackFilters = (): FeedbackFilters | null => current;
