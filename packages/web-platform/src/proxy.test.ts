import { FORWARDED_CLIENT_IP_HEADER as CLIENT_IP } from "@smart-bet/contracts";
import { describe, expect, it, vi } from "vitest";
import type { ClientIpSource } from "./client-ip.ts";
import { MAX_BODY_BYTES, proxyToApi } from "./proxy.ts";
import type { WebPlatformSettings } from "./settings.ts";

const apiUrl = "http://api.test:3001";
const behindEdge: WebPlatformSettings = { apiUrl, clientIp: { kind: "header", name: "x-real-ip" } };

const okFetch = () =>
  vi.fn(async (_url: URL | RequestInfo, _init?: RequestInit) => new Response("{}"));

const forwarded = async (
  headers: Record<string, string>,
  config: WebPlatformSettings = behindEdge,
  path = "/api/auth/sign-in/email",
) => {
  const get = okFetch();
  const res = await proxyToApi(
    new Request(`http://localhost:3000${path}`, { method: "POST", headers, body: "{}" }),
    config,
    get as typeof fetch,
  );
  const [url, init] = get.mock.calls[0] ?? [];
  return { res, url, headers: new Headers(init?.headers), init };
};

describe("proxyToApi", () => {
  it("forwards method, path, query, body and the headers Better Auth needs", async () => {
    const get = okFetch();
    const request = new Request("http://localhost:3000/api/auth/sign-in/email?x=1", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "a=1",
        origin: "http://localhost:3000",
        "x-real-ip": "203.0.113.9",
        host: "localhost:3000",
      },
      body: JSON.stringify({ email: "a@example.com" }),
    });

    await proxyToApi(request, behindEdge, get as typeof fetch);

    const [url, init] = get.mock.calls[0] ?? [];
    expect(String(url)).toBe("http://api.test:3001/api/auth/sign-in/email?x=1");
    expect(init?.method).toBe("POST");
    expect(new TextDecoder().decode(init?.body as Uint8Array)).toBe('{"email":"a@example.com"}');
    const headers = new Headers(init?.headers);
    expect(headers.get("cookie")).toBe("a=1");
    expect(headers.get("origin")).toBe("http://localhost:3000");
    expect(headers.get(CLIENT_IP)).toBe("203.0.113.9");
    expect(headers.has("x-forwarded-for")).toBe(false);
    expect(headers.has("host")).toBe(false);
  });

  it("ignores a spoofed x-forwarded-for: the same client keeps the same address", async () => {
    const first = await forwarded({ "x-real-ip": "203.0.113.9", "x-forwarded-for": "1.1.1.1" });
    const second = await forwarded({ "x-real-ip": "203.0.113.9", "x-forwarded-for": "2.2.2.2" });

    expect(first.headers.get(CLIENT_IP)).toBe("203.0.113.9");
    expect(second.headers.get(CLIENT_IP)).toBe("203.0.113.9");
  });

  it("replaces a client-supplied forwarded client-IP header with the resolved address", async () => {
    const { headers } = await forwarded({ "x-real-ip": "203.0.113.9", [CLIENT_IP]: "1.2.3.4" });
    expect(headers.get(CLIENT_IP)).toBe("203.0.113.9");
  });

  it("gives two clients two addresses", async () => {
    const a = await forwarded({ "x-real-ip": "203.0.113.9" });
    const b = await forwarded({ "x-real-ip": "198.51.100.7" });
    expect(a.headers.get(CLIENT_IP)).not.toBe(b.headers.get(CLIENT_IP));
  });

  it("takes the address the trusted proxies appended, not the client's entries", async () => {
    const hops: WebPlatformSettings = { apiUrl, clientIp: { kind: "forwardedFor", hops: 1 } };
    const spoofed = await forwarded({ "x-forwarded-for": "1.1.1.1, 203.0.113.9" }, hops);
    const plain = await forwarded({ "x-forwarded-for": "203.0.113.9" }, hops);

    expect(spoofed.headers.get(CLIENT_IP)).toBe("203.0.113.9");
    expect(plain.headers.get(CLIENT_IP)).toBe("203.0.113.9");
  });

  it("counts every request as the local client in development", async () => {
    const local: WebPlatformSettings = {
      apiUrl,
      clientIp: { kind: "local" } satisfies ClientIpSource,
    };
    const { headers } = await forwarded({ "x-forwarded-for": "1.1.1.1" }, local);
    expect(headers.get(CLIENT_IP)).toBe("127.0.0.1");
  });

  it("refuses a request whose address the trusted source does not give", async () => {
    const { res, url } = await forwarded({ "x-forwarded-for": "203.0.113.9" });
    expect(res.status).toBe(400);
    expect(url).toBeUndefined();
  });

  it.each(["/api/auth/%2e%2e/admin/invites", "/api/auth/%2E%2E/%2e%2e/flags"])(
    "answers 404 instead of leaving /api/auth/ for %s",
    async (path) => {
      const { res, url } = await forwarded({ "x-real-ip": "203.0.113.9" }, behindEdge, path);
      expect(res.status).toBe(404);
      expect(url).toBeUndefined();
    },
  );

  it("answers 404 for a path that would name another host", async () => {
    const { res, url } = await forwarded(
      { "x-real-ip": "203.0.113.9" },
      behindEdge,
      "//evil.test/api/auth/sign-in/email",
    );
    expect(res.status).toBe(404);
    expect(url).toBeUndefined();
  });

  it("keeps an encoded slash inside /api/auth/", async () => {
    const { url } = await forwarded(
      { "x-real-ip": "203.0.113.9" },
      behindEdge,
      "/api/auth/..%2fadmin/invites",
    );
    expect(new URL(String(url)).pathname).toBe("/api/auth/..%2fadmin/invites");
  });

  it("refuses a body over the limit", async () => {
    const get = okFetch();
    const res = await proxyToApi(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "x-real-ip": "203.0.113.9" },
        body: "x".repeat(MAX_BODY_BYTES + 1),
      }),
      behindEdge,
      get as typeof fetch,
    );
    expect(res.status).toBe(413);
    expect(get).not.toHaveBeenCalled();
  });

  it("refuses a streamed body over the limit that declares no length", async () => {
    const get = okFetch();
    const chunk = new Uint8Array(1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        // Never ends on its own: the proxy must stop reading once the cap is passed.
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    const request = new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: { "x-real-ip": "203.0.113.9" },
      body,
      duplex: "half",
    } as RequestInit);
    expect(request.headers.has("content-length")).toBe(false);

    const res = await proxyToApi(request, behindEdge, get as typeof fetch);

    expect(res.status).toBe(413);
    expect(get).not.toHaveBeenCalled();
    expect(sent).toBeLessThanOrEqual(MAX_BODY_BYTES + 2 * chunk.byteLength);
  });

  it("forwards a streamed body under the limit", async () => {
    const { init } = await forwarded({ "x-real-ip": "203.0.113.9" });
    expect(new TextDecoder().decode(init?.body as Uint8Array)).toBe("{}");
  });

  it("returns status, body and every Set-Cookie header", async () => {
    const upstream = new Response('{"code":"X"}', { status: 403 });
    upstream.headers.append("set-cookie", "a=1; Path=/; HttpOnly");
    upstream.headers.append("set-cookie", "b=2; Path=/; HttpOnly");
    upstream.headers.set("content-type", "application/json");

    const res = await proxyToApi(
      new Request("http://localhost:3000/api/auth/get-session", {
        headers: { "x-real-ip": "203.0.113.9" },
      }),
      behindEdge,
      (async () => upstream) as typeof fetch,
    );

    expect(res.status).toBe(403);
    expect(await res.text()).toBe('{"code":"X"}');
    expect(res.headers.getSetCookie()).toEqual(["a=1; Path=/; HttpOnly", "b=2; Path=/; HttpOnly"]);
    expect(res.headers.get("content-type")).toBe("application/json");
  });
});
