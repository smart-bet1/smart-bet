import type { NewFeedback } from "../domain/feedback.ts";

// Interfaces this module's use cases need; infrastructure/ implements them.

export type FeedbackStore = {
  /** Stores the feedback as new and returns its ID. */
  create: (feedback: NewFeedback) => Promise<{ id: string }>;
};
