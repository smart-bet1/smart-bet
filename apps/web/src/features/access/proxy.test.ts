import { describe, expect, it, vi } from "vitest";
import { proxyToApi } from "./proxy.ts";

const api = "http://api.test:3001";

describe("proxyToApi", () => {
  it("forwards method, path, query, body and the headers Better Auth needs", async () => {
    const get = vi.fn(async (_url: URL | RequestInfo, _init?: RequestInit) => new Response("{}"));
    const request = new Request("http://localhost:3000/api/auth/sign-in/email?x=1", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "a=1",
        origin: "http://localhost:3000",
        "x-forwarded-for": "203.0.113.9",
        host: "localhost:3000",
      },
      body: JSON.stringify({ email: "a@example.com" }),
    });

    await proxyToApi(request, api, get as typeof fetch);

    const [url, init] = get.mock.calls[0] ?? [];
    expect(String(url)).toBe("http://api.test:3001/api/auth/sign-in/email?x=1");
    expect(init?.method).toBe("POST");
    expect(new TextDecoder().decode(init?.body as ArrayBuffer)).toBe('{"email":"a@example.com"}');
    const headers = new Headers(init?.headers);
    expect(headers.get("cookie")).toBe("a=1");
    expect(headers.get("origin")).toBe("http://localhost:3000");
    expect(headers.get("x-forwarded-for")).toBe("203.0.113.9");
    expect(headers.has("host")).toBe(false);
  });

  it("returns status, body and every Set-Cookie header", async () => {
    const upstream = new Response('{"code":"X"}', { status: 403 });
    upstream.headers.append("set-cookie", "a=1; Path=/; HttpOnly");
    upstream.headers.append("set-cookie", "b=2; Path=/; HttpOnly");
    upstream.headers.set("content-type", "application/json");

    const res = await proxyToApi(
      new Request("http://localhost:3000/api/auth/get-session"),
      api,
      (async () => upstream) as typeof fetch,
    );

    expect(res.status).toBe(403);
    expect(await res.text()).toBe('{"code":"X"}');
    expect(res.headers.getSetCookie()).toEqual(["a=1; Path=/; HttpOnly", "b=2; Path=/; HttpOnly"]);
    expect(res.headers.get("content-type")).toBe("application/json");
  });
});
