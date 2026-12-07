import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { resolveClientIp } from "../../client-ip.ts";
import { webConfig } from "../../config.ts";
import { ENTITLEMENTS_PATH, readEntitlements } from "./entitlements.ts";

// Server-side: who is signed in and what they may use, asked of the API with the browser's cookies
// and its resolved address (the API rate-limits per client; without it every visitor would share
// one bucket).

const sessionSchema = z.object({ user: z.object({ email: z.string() }) }).nullable();

export type WebSession = z.infer<typeof sessionSchema>;

// A hanging API must not hang every page that asks; like the flag reader's timeout.
const TIMEOUT_MS = 2_000;

/** Calls the API as the browser's user; null when there is no cookie or no client address. */
async function getAsUser(path: string): Promise<Response | null> {
  const cookie = (await cookies()).toString();
  if (!cookie) return null;
  const { apiUrl, clientIp } = webConfig();
  const ip = resolveClientIp(await headers(), clientIp);
  if (!ip) return null;
  return fetch(new URL(path, apiUrl), {
    headers: { cookie, [FORWARDED_CLIENT_IP_HEADER]: ip },
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/** Cached per request: one render asks the API once, however many components ask. */
export const getSession = cache(async (): Promise<WebSession> => {
  const res = await getAsUser("/api/auth/get-session");
  if (!res?.ok) return null;
  // An answer of another shape counts as signed out rather than an error page.
  const parsed = sessionSchema.safeParse(await res.json().catch(() => null));
  return parsed.success ? parsed.data : null;
});

/** What the signed-in user may use now, as the API decided; null when signed out. */
export async function getEntitlements() {
  const res = await getAsUser(ENTITLEMENTS_PATH);
  return res ? readEntitlements(res) : null;
}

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
