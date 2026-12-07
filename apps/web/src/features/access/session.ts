import type { EntitlementsClient } from "@smart-bet/core";
import {
  apiClient,
  apiReadHeaders,
  apiReadInit,
  readSession,
  type Session,
} from "@smart-bet/web-platform/server";
import { redirect } from "next/navigation";
import { cache } from "react";
import { webConfig } from "../../config.ts";
import { readEntitlements } from "./entitlements.ts";

// Server-side: who is signed in and what they may use, asked of the API with the browser's cookies
// and its resolved address. Each is cached per request: one render asks the API once, however
// many components ask.

export const getSession = cache(() => readSession(webConfig()));

/** What the signed-in user may use now, as the API decided; null when signed out. */
export const getEntitlements = cache(async () => {
  const { apiUrl, clientIp } = webConfig();
  const headers = await apiReadHeaders(clientIp);
  if (!headers) return null;
  const res = await apiClient<EntitlementsClient>(apiUrl).api.me.entitlements.$get(undefined, {
    headers,
    init: apiReadInit(),
  });
  return readEntitlements(res);
});

/**
 * Call at the top of every signed-in page: sends a visitor without a session to sign-in, and a
 * user whose access has ended to the screen that says so.
 */
export async function requireActiveAccount(): Promise<NonNullable<Session>> {
  const [session, entitlements] = await Promise.all([getSession(), getEntitlements()]);
  if (!session || !entitlements) redirect("/sign-in");
  if (!entitlements.features.data) redirect("/access-ended");
  return session;
}
