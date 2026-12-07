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

const deps = (status: number) => {
  const fetch = vi.fn(async () => new Response("{}", { status }));
  return {
    fetch,
    deps: {
      apiUrl: "http://api.test:3001",
      appVersion: "1.2.0+abc1234",
      cookie: "session=s",
      origin: "http://localhost:3000",
      fetch: fetch as unknown as typeof globalThis.fetch,
    },
  };
};

describe("postFeedback", () => {
  it("sends the cleaned draft with the app version, cookie and origin to the API", async () => {
    const { fetch, deps: d } = deps(201);
    expect(await postFeedback(draft, d)).toEqual({ ok: true });

    const [url, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.toString()).toBe("http://api.test:3001/api/feedback");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      "content-type": "application/json",
      cookie: "session=s",
      origin: "http://localhost:3000",
    });
    expect(JSON.parse(String(init.body))).toEqual({
      ...draft,
      context: { ...draft.context, url: "/matches?sport=football", appVersion: "1.2.0+abc1234" },
    });
  });

  it("refuses an invalid draft without calling the API", async () => {
    const { fetch, deps: d } = deps(201);
    expect(await postFeedback({ ...draft, text: " " }, d)).toEqual({ ok: false, error: "invalid" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("counts a missing cookie as signed out without calling the API", async () => {
    const { fetch, deps: d } = deps(201);
    expect(await postFeedback(draft, { ...d, cookie: "" })).toEqual({
      ok: false,
      error: "signedOut",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [401, "signedOut"],
    [400, "invalid"],
    [403, "unexpected"],
    [404, "unexpected"],
    [500, "unexpected"],
  ])("maps API status %i to %s", async (status, error) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await postFeedback(draft, deps(status).deps)).toEqual({ ok: false, error });
  });

  it("reports a network failure as unexpected", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const d = { ...deps(201).deps, fetch: fetch as unknown as typeof globalThis.fetch };
    expect(await postFeedback(draft, d)).toEqual({ ok: false, error: "unexpected" });
  });
});
