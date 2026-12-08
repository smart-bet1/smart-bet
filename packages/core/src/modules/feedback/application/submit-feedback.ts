import type { FeedbackRequest } from "@smart-bet/contracts";
import type { FeedbackStore } from "./ports.ts";

/** Stores a signed-in user's feedback with its context, as a new report for the admin inbox. */
export const submitFeedback = (
  store: FeedbackStore,
  { authorId, request }: { authorId: string; request: FeedbackRequest },
): Promise<{ id: string }> =>
  store.create({
    authorId,
    text: request.text,
    category: request.category,
    url: request.context.url,
    filters: request.context.filters,
    theme: request.context.theme,
    appVersion: request.context.appVersion,
    clientTime: new Date(request.context.clientTime),
    truncated: request.context.truncated,
  });
