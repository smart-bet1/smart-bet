import { API_ERROR_CODES, type ApiError, FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { resolveClientIp } from "./client-ip.ts";
import type { WebPlatformSettings } from "./settings.ts";

// The browser talks to Better Auth through the frontend's own /api/auth, which forwards to the
// API. Cookies are then first-party to that frontend's origin, with no CORS and no cross-site
// cookies.

export const AUTH_PREFIX = "/api/auth/";

/** Auth requests are small JSON bodies; anything larger is refused before it is read in full. */
export const MAX_BODY_BYTES = 16 * 1024;

const REQUEST_HEADERS = [
  "accept",
  "content-type",
  "cookie",
  // Better Auth checks these against its trusted origins (CSRF protection).
  "origin",
  "referer",
  "sec-fetch-dest",
  "sec-fetch-mode",
  "sec-fetch-site",
  "user-agent",
  "x-request-id",
];

// fetch already decoded the body, and Set-Cookie is copied one by one below.
const DROPPED_RESPONSE_HEADERS = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "set-cookie",
  "transfer-encoding",
]);

const error = (status: number, body: ApiError) => Response.json(body, { status });

/** Reads the body, or returns null as soon as it passes the cap, whatever content-length says. */
async function readBody(request: Request): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return null;
  const body = new Uint8Array(MAX_BODY_BYTES);
  let size = 0;
  if (!request.body) return body.subarray(0, 0);
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return body.subarray(0, size);
    if (size + value.byteLength > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    body.set(value, size);
    size += value.byteLength;
  }
}

export async function proxyToApi(
  request: Request,
  { apiUrl, clientIp }: WebPlatformSettings,
  get: typeof fetch = fetch,
): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const target = new URL(pathname + search, apiUrl);
  // URL parsing resolves "..", including "%2e%2e"; the result must still be an auth route on the
  // API, whatever the incoming path looked like (a path starting with "//" names another host).
  if (target.origin !== new URL(apiUrl).origin || !target.pathname.startsWith(AUTH_PREFIX))
    return error(404, { code: API_ERROR_CODES.NOT_FOUND, message: "Not found" });

  const ip = resolveClientIp(request.headers, clientIp);
  if (!ip)
    return error(400, {
      code: API_ERROR_CODES.CLIENT_IP_UNKNOWN,
      message: "The client address is unknown",
    });

  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  // Exactly one address, resolved above, in a header only the frontend sets: the client's own
  // x-forwarded-for is never passed on.
  headers.set(FORWARDED_CLIENT_IP_HEADER, ip);

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? await readBody(request) : null;
  if (hasBody && body === null)
    return error(413, {
      code: API_ERROR_CODES.PAYLOAD_TOO_LARGE,
      message: "Request body too large",
    });

  const upstream = await get(target, {
    method: request.method,
    headers,
    ...(body ? { body } : {}),
    redirect: "manual",
    cache: "no-store",
  });

  const responseHeaders = new Headers();
  for (const [name, value] of upstream.headers) {
    if (!DROPPED_RESPONSE_HEADERS.has(name)) responseHeaders.set(name, value);
  }
  for (const cookie of upstream.headers.getSetCookie())
    responseHeaders.append("set-cookie", cookie);
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}
