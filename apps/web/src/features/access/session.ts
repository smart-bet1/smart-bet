import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { webConfig } from "../../config.ts";
import { resolveClientIp } from "./client-ip.ts";

// Server-side: who is signed in, asked of the API with the browser's cookies and its resolved
// address (the API rate-limits per client; without it every visitor would share one bucket).

const sessionSchema = z.object({ user: z.object({ email: z.string() }) }).nullable();

export type WebSession = z.infer<typeof sessionSchema>;

export async function getSession(): Promise<WebSession> {
  const cookie = (await cookies()).toString();
  if (!cookie) return null;
  const { apiUrl, clientIp } = webConfig();
  const ip = resolveClientIp(await headers(), clientIp);
  if (!ip) return null;
  const res = await fetch(new URL("/api/auth/get-session", apiUrl), {
    headers: { cookie, [FORWARDED_CLIENT_IP_HEADER]: ip },
    cache: "no-store",
  });
  if (!res.ok) return null;
  // An answer of another shape counts as signed out rather than an error page.
  const parsed = sessionSchema.safeParse(await res.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}
