"use server";

import { apiRequest } from "@smart-bet/web-platform/server";
import { webConfig } from "../../config.ts";
import { postFeedback, type SendResult } from "./send.ts";

// A server action, not a proxy route: the browser posts to this app, which Next checks for a
// same-origin request, and the web server calls the API with the tester's cookies.

export async function sendFeedback(draft: unknown): Promise<SendResult> {
  const { apiUrl, appVersion, clientIp } = webConfig();
  return postFeedback(draft, { apiUrl, appVersion, request: await apiRequest(clientIp) });
}
