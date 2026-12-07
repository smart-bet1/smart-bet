import { connection } from "next/server";
import { getSession } from "../features/access/session.ts";
import { FeedbackButton } from "../features/feedback/feedback-button.tsx";
import { isWebFlagOn } from "../flags.ts";

// The feedback button on every screen of a signed-in user. It sits in the root layout, so it must
// never take a page down: when the API is slow or unreachable the button is simply not shown.

/** Whether a user is signed in; false while accounts are off or the API cannot say. */
export async function hasFeedbackSession(): Promise<boolean> {
  // Per request, never at build time: it depends on the visitor's cookies.
  await connection();
  try {
    // The flag is cached for 30 s; with accounts off nobody is signed in, so no session call.
    if (!(await isWebFlagOn("accounts"))) return false;
    return (await getSession()) !== null;
  } catch (error) {
    console.error("feedback button hidden: the session is unavailable", error);
    return false;
  }
}

export async function SignedInFeedback() {
  return (await hasFeedbackSession()) ? <FeedbackButton /> : null;
}
