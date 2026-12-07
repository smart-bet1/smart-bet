import type { Db } from "../../../platform/db/index.ts";
import type { FeedbackStore } from "../application/ports.ts";

export const createPrismaFeedbackStore = (db: Db): FeedbackStore => ({
  create: (feedback) => db.feedback.create({ data: feedback, select: { id: true } }),
});
