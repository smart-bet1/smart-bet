import { z } from "zod";
import { apiReadHeaders, apiReadInit } from "./api-client.ts";
import type { WebPlatformSettings } from "./settings.ts";

// Server-side: who is signed in, asked of the API with the browser's cookies and its resolved
// address (the API rate-limits per client; without it every visitor would share one bucket).

const sessionSchema = z.object({ user: z.object({ email: z.string() }) }).nullable();

export type Session = z.infer<typeof sessionSchema>;

/**
 * Not cached: wrap it in React's `cache` so one render asks the API once. Plain fetch: Better
 * Auth's routes are not Hono routes (docs/adr/005-accounts-and-sessions.md).
 */
export async function readSession({ apiUrl, clientIp }: WebPlatformSettings): Promise<Session> {
  const headers = await apiReadHeaders(clientIp);
  if (!headers) return null;
  const res = await fetch(new URL("/api/auth/get-session", apiUrl), {
    headers,
    ...apiReadInit(),
  });
  if (!res.ok) return null;
  // An answer of another shape counts as signed out rather than an error page.
  const parsed = sessionSchema.safeParse(await res.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}
