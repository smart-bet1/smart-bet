import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { WebPlatformSettings } from "./settings.ts";

const cookie = vi.hoisted(() => ({ value: "session=abc" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ toString: () => cookie.value }),
  headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }),
}));

const { readSession } = await import("./session.ts");

const settings: WebPlatformSettings = {
  apiUrl: "http://api.test",
  clientIp: { kind: "header", name: "x-real-ip" },
};
const session = { user: { email: "ann@example.com" } };

const answering = (response: () => Response) =>
  vi.fn(async (_url: URL | RequestInfo, _init?: RequestInit) => response());

beforeEach(() => {
  cookie.value = "session=abc";
});

describe("readSession", () => {
  it("asks get-session with the browser's cookie and resolved address, and no Origin", async () => {
    const { signal } = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(signal);
    const get = answering(() => Response.json(session));
    vi.stubGlobal("fetch", get);

    expect(await readSession(settings)).toEqual(session);

    const [url, init] = get.mock.calls[0] ?? [];
    expect(String(url)).toBe("http://api.test/api/auth/get-session");
    const headers = new Headers(init?.headers);
    expect(headers.get("cookie")).toBe("session=abc");
    expect(headers.get(FORWARDED_CLIENT_IP_HEADER)).toBe("203.0.113.7");
    expect(headers.has("origin")).toBe(false);
    expect(timeout).toHaveBeenCalledExactlyOnceWith(2_000);
    expect(init?.signal).toBe(signal);
  });

  it("does not call the API without a cookie", async () => {
    cookie.value = "";
    const get = answering(() => Response.json(session));
    vi.stubGlobal("fetch", get);
    expect(await readSession(settings)).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it("does not call the API when the trusted source gives no address", async () => {
    const get = answering(() => Response.json(session));
    vi.stubGlobal("fetch", get);
    const other: WebPlatformSettings = {
      ...settings,
      clientIp: { kind: "header", name: "x-other" },
    };
    expect(await readSession(other)).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    ["no session", () => Response.json(null)],
    ["401", () => new Response(null, { status: 401 })],
  ])("counts %s as signed out", async (_case, response) => {
    vi.stubGlobal("fetch", answering(response));
    expect(await readSession(settings)).toBeNull();
  });

  it.each([429, 500, 503])("throws on %i instead of counting it as signed out", async (status) => {
    vi.stubGlobal(
      "fetch",
      answering(() => new Response(null, { status })),
    );
    await expect(readSession(settings)).rejects.toThrow(
      `GET /api/auth/get-session answered ${status}`,
    );
  });

  it.each([
    ["an answer of another shape", () => Response.json({ user: { id: 1 } }), z.ZodError],
    ["a body that is not JSON", () => new Response("<html>"), SyntaxError],
  ])("throws on %s", async (_case, response, error) => {
    vi.stubGlobal("fetch", answering(response));
    await expect(readSession(settings)).rejects.toThrow(error);
  });
});
