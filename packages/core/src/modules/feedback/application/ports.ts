import type { AuditAction, FeedbackCategoryFilter, FeedbackStatus } from "@smart-bet/contracts";
import type { NewFeedback } from "../domain/feedback.ts";

// Interfaces this module's use cases need; infrastructure/ implements them.

/** A stored report as the admin inbox reads it, with its author's current email. */
export type FeedbackListing = Omit<NewFeedback, "clientTime" | "theme"> & {
  id: string;
  /** As stored: an unknown value is shown as it is rather than failing the inbox. */
  theme: string;
  status: FeedbackStatus;
  /** The author's email; null when the account no longer exists. */
  authorEmail: string | null;
  clientTime: Date;
  createdAt: Date;
};

/** Keyset position: reports strictly after this one, newest first. */
export type FeedbackCursor = { createdAt: Date; id: string };

/** Filters of the inbox; every one given must match. */
export type FeedbackFilter = {
  status?: FeedbackStatus | undefined;
  /** `none`: reports sent without a category. */
  category?: FeedbackCategoryFilter | undefined;
};

/** The audit record of a status change (ADR-003, "Users, Access and Billing"). */
export type FeedbackAuditEntry = {
  actorId: string;
  // Taken from the contract's list, so the admin area knows every action written.
  action: Extract<AuditAction, `feedback.${string}`>;
  targetType: "feedback";
  targetId: string;
  before: { status: FeedbackStatus };
  after: { status: FeedbackStatus };
};

export type FeedbackStore = {
  /** Stores the feedback as new and returns its ID. */
  create: (feedback: NewFeedback) => Promise<{ id: string }>;
  /** Reports ordered by createdAt, then id, both descending; at most `limit`. */
  list: (query: {
    filter: FeedbackFilter;
    cursor?: FeedbackCursor | undefined;
    limit: number;
  }) => Promise<FeedbackListing[]>;
  findById: (id: string) => Promise<FeedbackListing | null>;
  /**
   * Moves the report from `before` to `after` and writes the audit record, in one transaction.
   * False, writing nothing, when its status is no longer `before` (another admin was faster).
   */
  setStatus: (
    id: string,
    before: FeedbackStatus,
    after: FeedbackStatus,
    audit: FeedbackAuditEntry,
  ) => Promise<boolean>;
};
