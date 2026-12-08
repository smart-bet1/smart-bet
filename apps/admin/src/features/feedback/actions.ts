"use server";

import { apiRequest } from "@smart-bet/web-platform/server";
import { adminConfig } from "../../config.ts";
import { type StatusResult, setFeedbackStatus } from "./api.ts";

// A server action, not a proxy route: the browser posts to the admin app, which Next checks for a
// same-origin request, and the admin server calls the API with the admin's cookie and Origin.
// The API checks the route's own permission, so the action needs no admin check of its own.

export async function changeFeedbackStatus(id: string, status: string): Promise<StatusResult> {
  const { apiUrl, clientIp } = adminConfig();
  return setFeedbackStatus({ id, status }, { apiUrl, request: await apiRequest(clientIp) });
}
