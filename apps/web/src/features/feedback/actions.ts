"use server";

import { cookies, headers } from "next/headers";
import { webConfig } from "../../config.ts";
import { postFeedback, type SendResult } from "./send.ts";

// A server action, not a proxy route: the browser posts to this app, which Next checks for a
// same-origin request, and the web server calls the API with the tester's cookies.

export async function sendFeedback(draft: unknown): Promise<SendResult> {
  const { apiUrl, appVersion } = webConfig();
  return postFeedback(draft, {
    apiUrl,
    appVersion,
    cookie: (await cookies()).toString(),
    origin: (await headers()).get("origin"),
  });
}
