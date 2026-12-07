import { connection } from "next/server";
import { getSession } from "../features/access/session.ts";
import { FeedbackButton } from "../features/feedback/feedback-button.tsx";

// The feedback button on every screen of a signed-in user. While the accounts flag is off the
// API knows no session, so nobody sees it.
export async function SignedInFeedback() {
  // Per request, never at build time: it depends on the visitor's cookies.
  await connection();
  return (await getSession()) ? <FeedbackButton /> : null;
}
