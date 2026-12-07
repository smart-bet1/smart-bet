import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import type { Hono } from "hono";
import { hc } from "hono/client";
import { cookies, headers } from "next/headers";
import { resolveClientIp } from "./client-ip.ts";
import { webConfig } from "./config.ts";

// Server-side calls to the API's Hono routes, through the typed Hono client (ADR-003, "API
// Conventions"). Each module exports its routes' type, e.g. `apiClient<FeedbackClient>()`.

/** What a server-side API call passes on from the browser's request. */
export type ApiRequest = {
  cookie: string;
  /** The browser's Origin, which Next checked for a server action; the API checks it again. */
  origin: string | null;
  /** From the trusted source in config (the API rate-limits per client), never the client. */
  clientIp: string | null;
  /** Follows the call into the API's logs. */
  requestId: string;
};

export async function apiRequest(): Promise<ApiRequest> {
  const incoming = await headers();
  return {
    cookie: (await cookies()).toString(),
    origin: incoming.get("origin"),
    clientIp: resolveClientIp(incoming, webConfig().clientIp),
    requestId: crypto.randomUUID(),
  };
}

/**
 * Headers for the API call; null when the client address is unknown, or for a write when the origin
 * is. A page render sends no Origin, and the API checks it on writes only.
 */
export function apiHeaders(
  request: ApiRequest,
  kind: "read" | "write" = "write",
): Record<string, string> | null {
  if (!request.clientIp || (kind === "write" && !request.origin)) return null;
  return {
    cookie: request.cookie,
    ...(request.origin ? { origin: request.origin } : {}),
    [FORWARDED_CLIENT_IP_HEADER]: request.clientIp,
    "x-request-id": request.requestId,
  };
}

// biome-ignore lint/suspicious/noExplicitAny: hc's own constraint; any module's routes fit it.
type AnyRoutes = Hono<any, any, any>;

export const apiClient = <T extends AnyRoutes>(
  apiUrl: string = webConfig().apiUrl,
  fetch: typeof globalThis.fetch = globalThis.fetch,
) => hc<T>(apiUrl, { fetch });
