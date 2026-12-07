import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { describe, expect, it, vi } from "vitest";
import { postFeedback } from "./send.ts";

const draft = {
  text: "Не работает фильтр",
  category: "bug",
  context: {
    url: "/matches?sport=football&token=abc",
    filters: { sport: "football" },
    theme: "light",
    clientTime: "2026-12-07T12:00:00.000Z",
  },
};

const request = {
  cookie: "session=s",
  origin: "http://localhost:3000",
  clientIp: "203.0.113.7",
  requestId: "req-1",
};

const setup = (status: number) => {
  const fetch = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response("{}", { status }));
  const deps = {
    apiUrl: "http://api.test:3001",
    appVersion: "1.2.0+abc1234",
    request,
    fetch: fetch as unknown as typeof globalThis.fetch,
  };
  return { fetch, deps };
};

describe("postFeedback", () => {
  it("sends the cleaned draft with the app version, cookie, origin, client IP and request ID", async () => {
    const { fetch, deps } = setup(201);
    expect(await postFeedback(draft, deps)).toEqual({ ok: true });

    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(String(url)).toBe("http://api.test:3001/api/feedback");
    expect(init?.method).toBe("POST");
    const headers = new Headers(init?.headers);
    expect(headers.get("content-type")).toMatch(/^application\/json/);
    expect(headers.get("cookie")).toBe("session=s");
    expect(headers.get("origin")).toBe("http://localhost:3000");
    expect(headers.get(FORWARDED_CLIENT_IP_HEADER)).toBe("203.0.113.7");
    expect(headers.get("x-request-id")).toBe("req-1");
    expect(JSON.parse(String(init?.body))).toEqual({
      ...draft,
      context: {
        ...draft.context,
        url: "/matches?sport=football",
        truncated: false,
        appVersion: "1.2.0+abc1234",
      },
    });
  });

  it("refuses invalid text without calling the API", async () => {
    const { fetch, deps } = setup(201);
    expect(await postFeedback({ ...draft, text: " " }, deps)).toEqual({
      ok: false,
      error: "invalidText",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("names a bad context apart from bad text", async () => {
    const { fetch, deps } = setup(201);
    const bad = { ...draft, context: { ...draft.context, url: "https://evil.example/" } };
    expect(await postFeedback(bad, deps)).toEqual({ ok: false, error: "invalidContext" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("counts a missing cookie as signed out without calling the API", async () => {
    const { fetch, deps } = setup(201);
    const result = await postFeedback(draft, { ...deps, request: { ...request, cookie: "" } });
    expect(result).toEqual({ ok: false, error: "signedOut" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["origin", { origin: null }],
    ["client IP", { clientIp: null }],
  ])("does not call the API without a known %s", async (_name, missing) => {
    const { fetch, deps } = setup(201);
    const result = await postFeedback(draft, { ...deps, request: { ...request, ...missing } });
    expect(result).toEqual({ ok: false, error: "unexpected" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [401, "signedOut"],
    [400, "invalidContext"],
    [403, "unexpected"],
    [404, "unexpected"],
    [500, "unexpected"],
  ])("maps API status %i to %s", async (status, error) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await postFeedback(draft, setup(status).deps)).toEqual({ ok: false, error });
  });

  it("reports a network failure as unexpected", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps } = setup(201);
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const result = await postFeedback(draft, {
      ...deps,
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    expect(result).toEqual({ ok: false, error: "unexpected" });
  });
});
