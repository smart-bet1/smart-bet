import type { ComponentProps } from "react";
import { FeedbackButton } from "../../../features/feedback/feedback-button.tsx";
import { hasFeedbackSession } from "../../signed-in-feedback.tsx";

/** The feedback button without signing in; a signed-in user already has the layout's one. */
export async function DevFeedbackButton(props: ComponentProps<typeof FeedbackButton>) {
  return (await hasFeedbackSession()) ? null : <FeedbackButton {...props} />;
}
