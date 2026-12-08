import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cookie = vi.hoisted(() => ({ value: "session=abc" }));
const redirect = vi.hoisted(() =>
  vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
);
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ toString: () => cookie.value }),
  headers: async () => new Headers(),
}));
vi.mock("../../config.ts", () => ({
  webConfig: () => ({ apiUrl: "http://api.test", clientIp: { kind: "local" } }),
}));

const { requireActiveAccount } = await import("./session.ts");

const session = { user: { email: "ann@example.com" } };

/** Answers the API's session and entitlements calls. */
const api = (answers: {
  session: unknown;
  data?: boolean;
  entitlementsStatus?: number;
  sessionStatus?: number;
}) =>
  vi.fn(async (url: URL | RequestInfo) => {
    const path = new URL(String(url)).pathname;
    if (path === "/api/auth/get-session")
      return answers.sessionStatus
        ? new Response(null, { status: answers.sessionStatus })
        : Response.json(answers.session);
    // Any other path means the client called the wrong URL.
    if (path !== "/api/me/entitlements") return new Response(null, { status: 404 });
    // The API answers 401 to a cookie it does not know, on every route.
    const status = answers.session === null ? 401 : answers.entitlementsStatus;
    if (status) return new Response(null, { status });
    return Response.json({ features: { data: answers.data } });
  });

beforeEach(() => {
  cookie.value = "session=abc";
  redirect.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requireActiveAccount", () => {
  it("sends a visitor without a cookie to sign-in", async () => {
    cookie.value = "";
    vi.stubGlobal("fetch", api({ session: null }));
    await expect(requireActiveAccount()).rejects.toThrow("NEXT_REDIRECT /sign-in");
  });

  it("sends a visitor whose session the API does not know to sign-in", async () => {
    vi.stubGlobal("fetch", api({ session: null }));
    await expect(requireActiveAccount()).rejects.toThrow("NEXT_REDIRECT /sign-in");
  });

  it("sends a user whose access has ended to the ended-access screen", async () => {
    vi.stubGlobal("fetch", api({ session, data: false }));
    await expect(requireActiveAccount()).rejects.toThrow("NEXT_REDIRECT /access-ended");
  });

  it("returns the session of a user whose access is active", async () => {
    const get = api({ session, data: true });
    vi.stubGlobal("fetch", get);
    expect(await requireActiveAccount()).toEqual(session);
    expect(redirect).not.toHaveBeenCalled();
    // Both calls go out with the browser's cookie, though a page render has no Origin.
    expect(get).toHaveBeenCalledTimes(2);
    for (const [url, init] of get.mock.calls as unknown as [URL | string, RequestInit][]) {
      expect(new Headers(init.headers).get("cookie"), String(url)).toBe("session=abc");
      expect(new Headers(init.headers).get("origin")).toBeNull();
    }
  });

  it.each([429, 500])(
    "shows an error, not sign-in, when the session read answers %i",
    async (status) => {
      vi.stubGlobal("fetch", api({ session, data: true, sessionStatus: status }));
      await expect(requireActiveAccount()).rejects.toThrow(`answered ${status}`);
      expect(redirect).not.toHaveBeenCalled();
    },
  );

  it("fails rather than guess when the API cannot answer", async () => {
    vi.stubGlobal("fetch", api({ session, entitlementsStatus: 500 }));
    await expect(requireActiveAccount()).rejects.toThrow(/500/);
    expect(redirect).not.toHaveBeenCalled();
  });
});
