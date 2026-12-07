import type { EntitlementsClient } from "@smart-bet/core";
import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { apiClient, apiHeaders, apiRequest } from "../../api-client.ts";
import { webConfig } from "../../config.ts";
import { readEntitlements } from "./entitlements.ts";

// Server-side: who is signed in and what they may use, asked of the API with the browser's cookies
// and its resolved address (the API rate-limits per client; without it every visitor would share
// one bucket).

const sessionSchema = z.object({ user: z.object({ email: z.string() }) }).nullable();

export type WebSession = z.infer<typeof sessionSchema>;

// A hanging API must not hang every page that asks; like the flag reader's timeout.
const TIMEOUT_MS = 2_000;

/** Headers to read from the API as the browser's user; null without a cookie or client address. */
async function readHeaders(): Promise<Record<string, string> | null> {
  const request = await apiRequest();
  return request.cookie ? apiHeaders(request, "read") : null;
}

const requestInit = () =>
  ({ cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) }) satisfies RequestInit;

/**
 * Cached per request: one render asks the API once, however many components ask. Plain fetch:
 * Better Auth's routes are not Hono routes (docs/adr/005-accounts-and-sessions.md).
 */
export const getSession = cache(async (): Promise<WebSession> => {
  const headers = await readHeaders();
  if (!headers) return null;
  const res = await fetch(new URL("/api/auth/get-session", webConfig().apiUrl), {
    headers,
    ...requestInit(),
  });
  if (!res.ok) return null;
  // An answer of another shape counts as signed out rather than an error page.
  const parsed = sessionSchema.safeParse(await res.json().catch(() => null));
  return parsed.success ? parsed.data : null;
});

/** What the signed-in user may use now, as the API decided; null when signed out. */
export const getEntitlements = cache(async () => {
  const headers = await readHeaders();
  if (!headers) return null;
  const res = await apiClient<EntitlementsClient>().api.me.entitlements.$get(undefined, {
    headers,
    init: requestInit(),
  });
  return readEntitlements(res);
});

/**
 * Call at the top of every signed-in page: sends a visitor without a session to sign-in, and a
 * user whose access has ended to the screen that says so.
 */
export async function requireActiveAccount(): Promise<NonNullable<WebSession>> {
  const [session, entitlements] = await Promise.all([getSession(), getEntitlements()]);
  if (!session || !entitlements) redirect("/sign-in");
  if (!entitlements.features.data) redirect("/access-ended");
  return session;
}
