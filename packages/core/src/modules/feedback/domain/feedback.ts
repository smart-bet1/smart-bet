import type { FeedbackRequest } from "@smart-bet/contracts";

// Feedback moves from new to in progress to done as the team works on it; it starts as new.
export const feedbackStatuses = ["new", "in_progress", "done"] as const;
export type FeedbackStatus = (typeof feedbackStatuses)[number];

/** Feedback as sent, with its author, before it is stored. */
export type NewFeedback = {
  authorId: string;
  text: string;
  category: FeedbackRequest["category"];
  url: string;
  filters: FeedbackRequest["context"]["filters"];
  theme: FeedbackRequest["context"]["theme"];
  appVersion: string;
  clientTime: Date;
};
