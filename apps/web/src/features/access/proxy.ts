// The browser talks to Better Auth through this web app's own /api/auth, which forwards to the
// API. Cookies are then first-party to the web origin, with no CORS and no cross-site cookies.

const REQUEST_HEADERS = [
  "accept",
  "content-type",
  "cookie",
  // Better Auth checks these against the trusted web origin (CSRF protection).
  "origin",
  "referer",
  "sec-fetch-dest",
  "sec-fetch-mode",
  "sec-fetch-site",
  "user-agent",
  // Rate limits count per client IP; the API reads it from here.
  "x-forwarded-for",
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

export async function proxyToApi(
  request: Request,
  apiUrl: string,
  get: typeof fetch = fetch,
): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const upstream = await get(new URL(pathname + search, apiUrl), {
    method: request.method,
    headers,
    ...(hasBody ? { body: await request.arrayBuffer() } : {}),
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
