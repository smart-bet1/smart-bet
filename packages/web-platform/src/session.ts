import { z } from "zod";
import { apiReadHeaders, apiReadInit } from "./api-client.ts";
import type { WebPlatformSettings } from "./settings.ts";

// Server-side: who is signed in, asked of the API with the browser's cookies. The resolved client
// address goes along so Better Auth sees the real client, as on every API read.

const sessionSchema = z.object({ user: z.object({ email: z.string() }) }).nullable();

export type Session = z.infer<typeof sessionSchema>;

/**
 * Null when signed out; throws when the API refuses or fails, so the page shows an error instead
 * of a signed-out view. Not cached: wrap it in React's `cache` so one render asks the API once.
 * Plain fetch: Better Auth's routes are not Hono routes (docs/adr/005-accounts-and-sessions.md).
 */
export async function readSession(
  { apiUrl, clientIp }: WebPlatformSettings,
  timeout?: (ms: number) => AbortSignal,
): Promise<Session> {
  const headers = await apiReadHeaders(clientIp);
  if (!headers) return null;
  const res = await fetch(new URL("/api/auth/get-session", apiUrl), {
    headers,
    ...apiReadInit(timeout),
  });
  if (res.status === 401) return null;
  // A refused or failed read (429, 5xx) is an error, not a signed-out visitor.
  if (!res.ok) throw new Error(`GET /api/auth/get-session answered ${res.status}`);
  return sessionSchema.parse(await res.json());
}
