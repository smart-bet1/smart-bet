import type { FeedbackRequest } from "@smart-bet/contracts";

/** Feedback as sent, with its author, before it is stored; it is stored with the status new. */
export type NewFeedback = {
  authorId: string;
  text: string;
  category: FeedbackRequest["category"];
  url: string;
  filters: FeedbackRequest["context"]["filters"];
  theme: FeedbackRequest["context"]["theme"];
  appVersion: string;
  clientTime: Date;
  /** The URL or the filter state was cut to fit the limits. */
  truncated: boolean;
};
