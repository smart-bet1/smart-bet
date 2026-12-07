import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";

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

/**
 * Headers for the API call; null when the client address is unknown, or for a write when the origin
 * is. A page render sends no Origin, and the API checks it on writes only.
 */
export function apiHeaders(
  request: ApiRequest,
  kind: "read" | "write",
): Record<string, string> | null {
  if (!request.clientIp || (kind === "write" && !request.origin)) return null;
  return {
    cookie: request.cookie,
    ...(request.origin ? { origin: request.origin } : {}),
    [FORWARDED_CLIENT_IP_HEADER]: request.clientIp,
    "x-request-id": request.requestId,
  };
}
