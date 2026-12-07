import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cookie = vi.hoisted(() => ({ value: "session=abc" }));
const clientIp = vi.hoisted(() => ({ value: "local" as "local" | "unset" }));
const redirect = vi.hoisted(() =>
  vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
);
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ toString: () => cookie.value }),
  headers: async () => new Headers(),
}));
vi.mock("../../config.ts", () => ({
  adminConfig: () => ({
    apiUrl: "http://api.test",
    // A header the request does not carry: the trusted source gives no address.
    clientIp:
      clientIp.value === "local" ? { kind: "local" } : { kind: "header", name: "x-real-ip" },
  }),
}));

const { checkAdmin, requireAdmin } = await import("./admin-gate.ts");

const me = { id: "u1", role: "admin", permissions: ["admin.access"] };

const answering = (response: () => Response | Promise<Response>) =>
  vi.fn(async (_url: URL | RequestInfo, _init?: RequestInit) => response());

beforeEach(() => {
  cookie.value = "session=abc";
  clientIp.value = "local";
  redirect.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("checkAdmin", () => {
  it("asks GET /api/admin/me with the browser's cookie and address, and no Origin", async () => {
    const get = answering(() => Response.json(me));
    vi.stubGlobal("fetch", get);

    expect(await checkAdmin()).toEqual({ kind: "admin", me });

    const [url, init] = get.mock.calls[0] ?? [];
    expect(new URL(String(url instanceof Request ? url.url : url)).pathname).toBe("/api/admin/me");
    const headers = new Headers(init?.headers ?? (url instanceof Request ? url.headers : {}));
    expect(headers.get("cookie")).toBe("session=abc");
    expect(headers.get(FORWARDED_CLIENT_IP_HEADER)).toBe("127.0.0.1");
    expect(headers.has("origin")).toBe(false);
  });

  it("counts a visitor without a cookie as signed out, without asking the API", async () => {
    cookie.value = "";
    const get = answering(() => Response.json(me));
    vi.stubGlobal("fetch", get);
    expect(await checkAdmin()).toEqual({ kind: "signedOut" });
    expect(get).not.toHaveBeenCalled();
  });

  it("counts a missing client address as unavailable, not signed out", async () => {
    clientIp.value = "unset";
    const get = answering(() => Response.json(me));
    vi.stubGlobal("fetch", get);
    expect(await checkAdmin()).toEqual({ kind: "unavailable" });
    expect(get).not.toHaveBeenCalled();
  });
});

describe("requireAdmin", () => {
  it("returns the admin on 200, without redirecting", async () => {
    vi.stubGlobal(
      "fetch",
      answering(() => Response.json(me)),
    );
    expect(await requireAdmin()).toEqual(me);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("sends a visitor the API does not know (401) to sign-in", async () => {
    vi.stubGlobal(
      "fetch",
      answering(() => new Response(null, { status: 401 })),
    );
    await expect(requireAdmin()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(redirect).toHaveBeenCalledWith("/sign-in");
  });

  it("sends a user who is not an admin (403) to sign-in with a refusal", async () => {
    vi.stubGlobal(
      "fetch",
      answering(() => new Response(null, { status: 403 })),
    );
    await expect(requireAdmin()).rejects.toThrow("NEXT_REDIRECT /sign-in?notice=refused");
  });

  it.each([
    ["an error status", () => new Response(null, { status: 500 })],
    ["the accounts flag off (404)", () => new Response(null, { status: 404 })],
    ["an answer of another shape", () => Response.json({ id: 1 })],
    ["a body that is not JSON", () => new Response("<html>")],
    [
      "a network error",
      () => {
        throw new TypeError("fetch failed");
      },
    ],
  ])("sends the visitor to sign-in as unavailable on %s", async (_case, response) => {
    vi.stubGlobal("fetch", answering(response));
    await expect(requireAdmin()).rejects.toThrow("NEXT_REDIRECT /sign-in?notice=unavailable");
  });
});
