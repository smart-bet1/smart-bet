import type { Hono } from "hono";
import { hc } from "hono/client";
import { cookies, headers } from "next/headers";
import { type ApiRequest, apiHeaders } from "./api-headers.ts";
import { type ClientIpSource, resolveClientIp } from "./client-ip.ts";

// Server-side calls to the API's Hono routes, through the typed Hono client (ADR-003, "API
// Conventions"). Each module exports its routes' type, e.g. `apiClient<FeedbackClient>(apiUrl)`.

// A hanging API must not hang every page that reads from it; like the flag reader's timeout.
const READ_TIMEOUT_MS = 2_000;

export async function apiRequest(clientIp: ClientIpSource): Promise<ApiRequest> {
  const incoming = await headers();
  return {
    cookie: (await cookies()).toString(),
    origin: incoming.get("origin"),
    clientIp: resolveClientIp(incoming, clientIp),
    requestId: crypto.randomUUID(),
  };
}

/** Headers to read from the API as the browser's user; null without a cookie or client address. */
export async function apiReadHeaders(
  clientIp: ClientIpSource,
): Promise<Record<string, string> | null> {
  const request = await apiRequest(clientIp);
  return request.cookie ? apiHeaders(request, "read") : null;
}

/** Request options for a read made while rendering a page. */
export const apiReadInit = (timeout: (ms: number) => AbortSignal = AbortSignal.timeout) =>
  ({ cache: "no-store", signal: timeout(READ_TIMEOUT_MS) }) satisfies RequestInit;

// biome-ignore lint/suspicious/noExplicitAny: hc's own constraint; any module's routes fit it.
type AnyRoutes = Hono<any, any, any>;

export const apiClient = <T extends AnyRoutes>(
  apiUrl: string,
  fetch: typeof globalThis.fetch = globalThis.fetch,
) => hc<T>(apiUrl, { fetch });
