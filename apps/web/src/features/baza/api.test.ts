import { matchGridColumns } from "@smart-bet/contracts";
import { describe, expect, it, vi } from "vitest";
import { recordBazaFilterApplied, saveBazaFilter } from "./actions.ts";
import { confirmFilterApplied, saveFilter, searchMatches, summarizeMatches } from "./api.ts";

// The server action's own dependencies; any call to them would mean the API was asked.
const webConfig = vi.hoisted(() => vi.fn());
const apiRequest = vi.hoisted(() => vi.fn());
const isWebFlagOn = vi.hoisted(() => vi.fn());
vi.mock("../../config.ts", () => ({ webConfig }));
vi.mock("../../flags.ts", () => ({ isWebFlagOn }));
vi.mock("../../lib/request-time-zone.ts", () => ({ requestTimeZone: vi.fn() }));
vi.mock("@smart-bet/web-platform/server", async (original) => ({
  ...(await original<typeof import("@smart-bet/web-platform/server")>()),
  apiRequest,
}));

const request = {
  cookie: "session=s",
  origin: null,
  clientIp: "203.0.113.7",
  requestId: "req-1",
};
const PAGE = {
  asOf: "2026-12-10T10:00:00.000Z",
  smallSampleThreshold: 10,
  rows: [],
  nextCursor: null,
  prevCursor: null,
};

function answering(status: number, body: unknown) {
  return vi.fn<typeof fetch>(async () => Response.json(body, { status }));
}

describe("explicit filter application", () => {
  const record = (fetch: typeof globalThis.fetch) =>
    confirmFilterApplied(
      { home: "2.1", to: "2025-03-31T21:00:00.000Z" },
      { apiUrl: "http://api.test", request: { ...request, origin: "http://web.test" }, fetch },
    );

  it("posts JSON with the session and browser origin; 204 needs no response body", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 204 }));
    expect(await record(fetch)).toBe(true);
    const [rawUrl, init] = fetch.mock.calls[0] ?? [];
    const url = new URL(String(rawUrl));
    expect(url.pathname).toBe("/api/baza/filter-applied");
    expect(url.search).toBe("");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify({ home: "2.1", to: "2025-03-31T21:00:00.000Z" }));
    const headers = new Headers(init?.headers);
    expect(headers.get("cookie")).toBe("session=s");
    expect(headers.get("origin")).toBe("http://web.test");
    expect(headers.get("content-type")).toContain("application/json");
  });

  it("does not expose a refusal body or transport error", async () => {
    const response = Response.json({ details: "not for logs" }, { status: 500 });
    expect(await record(async () => response)).toBe(false);
    expect(response.bodyUsed).toBe(false);
    expect(
      await record(async () => {
        throw new Error("not for logs");
      }),
    ).toBe(false);
  });

  it("does not construct a request when the flag is off", async () => {
    isWebFlagOn.mockResolvedValueOnce(false);
    await recordBazaFilterApplied({ home: "2.1" });
    expect(isWebFlagOn).toHaveBeenCalledWith("betaOverview");
    expect(apiRequest).not.toHaveBeenCalled();
  });
});

const search = (fetch: typeof globalThis.fetch, query = {}) =>
  searchMatches(query, { apiUrl: "http://api.test", request, fetch, timeZone: "Europe/Moscow" });

describe("searchMatches", () => {
  it("sends the query as the API reads it, days in the user's zone, with the browser's cookie and address", async () => {
    const fetch = answering(200, PAGE);
    expect(await search(fetch, { home: "2,1", to: "2025-03-31" })).toEqual({
      ok: true,
      page: PAGE,
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    const sent = new URL(String(url));
    expect(sent.pathname).toBe("/api/matches");
    expect(Object.fromEntries(sent.searchParams)).toEqual({
      home: "2,1",
      to: "2025-03-31T21:00:00.000Z",
    });
    const headers = new Headers(init?.headers);
    expect(headers.get("cookie")).toBe("session=s");
    expect(headers.get("x-smart-bet-client-ip")).toBe("203.0.113.7");
  });

  it("reports the fields a 400 refused", async () => {
    const fetch = answering(400, {
      code: "BAD_REQUEST",
      message: "Invalid request query",
      details: { home: ["expected decimal odds above 1, e.g. 2.1"], to: ["bad"] },
    });
    expect(await search(fetch, { home: "abc" })).toEqual({
      ok: false,
      error: "invalid",
      fields: ["home", "to"],
    });
  });

  it("blames the link for a 400 that names no field", async () => {
    expect(await search(answering(400, { code: "BAD_REQUEST" }))).toEqual({
      ok: false,
      error: "invalid",
      fields: ["link"],
    });
  });

  it.each([
    [401, "signedOut"],
    [403, "forbidden"],
    [404, "unavailable"],
    [500, "unavailable"],
    [418, "unexpected"],
  ])("maps %i to %s", async (status, error) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await search(answering(status, { code: "X" }))).toEqual({ ok: false, error });
  });

  it("calls nothing without a session", async () => {
    const fetch = answering(200, PAGE);
    const result = await searchMatches(
      {},
      { apiUrl: "http://api.test", request: { ...request, cookie: "" }, fetch, timeZone: "UTC" },
    );
    expect(result).toEqual({ ok: false, error: "signedOut" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports an answer of another shape, or none, without throwing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await search(answering(200, { rows: "x" }))).toEqual({
      ok: false,
      error: "unexpected",
    });
    const failing = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await search(failing)).toEqual({ ok: false, error: "unavailable" });
  });
});

const SUMMARY = {
  asOf: "2026-12-10T10:00:00.000Z",
  smallSampleThreshold: 10,
  matchCount: 0,
  matches: [],
  outcomes: Object.fromEntries(
    matchGridColumns.map((column) => [
      column,
      {
        bets: 0,
        wins: 0,
        losses: 0,
        voids: 0,
        profit: "0",
        smallSample: true,
        equityCurve: { match: [], profit: [] },
      },
    ]),
  ),
};

const summarize = (fetch: typeof globalThis.fetch, query = {}) =>
  summarizeMatches(query, { apiUrl: "http://api.test", request, fetch, timeZone: "UTC" });

describe("summarizeMatches", () => {
  it("sends the grid's filters without its page or chart choice", async () => {
    const fetch = answering(200, SUMMARY);
    expect(
      await summarize(fetch, { home: "2,1", to: "2025-03-31", chart: "draw", cursor: "c1" }),
    ).toEqual({
      ok: true,
      summary: SUMMARY,
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    const sent = new URL(String(url));
    expect(sent.pathname).toBe("/api/matches/summary");
    expect(Object.fromEntries(sent.searchParams)).toEqual({
      home: "2,1",
      to: "2025-04-01T00:00:00.000Z",
    });
    expect(new Headers(init?.headers).get("cookie")).toBe("session=s");
  });

  it("reports refused filters without naming them: the grid does", async () => {
    expect(await summarize(answering(400, { code: "BAD_REQUEST" }), { home: "x" })).toEqual({
      ok: false,
      error: "invalid",
    });
  });

  it.each([
    [401, "signedOut"],
    [403, "forbidden"],
    [404, "unavailable"],
    [500, "unavailable"],
  ])("maps %i to %s", async (status, error) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await summarize(answering(status, { code: "X" }))).toEqual({ ok: false, error });
  });

  it("reports another shape as unexpected", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await summarize(answering(200, { asOf: "x" }))).toEqual({
      ok: false,
      error: "unexpected",
    });
  });
});

describe("saveFilter", () => {
  const writeRequest = { ...request, origin: "http://localhost:3000" };
  const save = (fetch: typeof globalThis.fetch, name = "Дома 2.1", search = {}) =>
    saveFilter(
      { name, search },
      { apiUrl: "http://api.test", request: writeRequest, fetch, timeZone: "Europe/Moscow" },
    );
  const SAVED = {
    id: "0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
    name: "Дома 2.1",
    mode: "corridor",
    state: { version: 1, filters: { home: "2,1" } },
    createdAt: "2026-12-10T10:00:00.000Z",
    updatedAt: "2026-12-10T10:00:00.000Z",
  };

  it("posts the search's filters under the name, with the browser's Origin", async () => {
    const fetch = answering(201, SAVED);
    expect(await save(fetch, "Дома 2.1", { home: "2,1", cursor: "c", chart: "draw" })).toEqual({
      ok: true,
      id: SAVED.id,
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(new URL(String(url)).pathname).toBe("/api/saved-filters");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      name: "Дома 2.1",
      mode: "corridor",
      state: { version: 1, filters: { home: "2,1" } },
    });
    expect(new Headers(init?.headers).get("origin")).toBe("http://localhost:3000");
  });

  it("refuses an empty name without asking the API", async () => {
    const fetch = answering(201, SAVED);
    expect(await save(fetch, "  ")).toEqual({ ok: false, error: "invalid" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [400, "BAD_REQUEST", "invalid"],
    [409, "SAVED_FILTER_LIMIT", "limit"],
    [401, "X", "signedOut"],
    [404, "NOT_FOUND", "unavailable"],
  ])("maps %i %s to %s", async (status, code, error) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await save(answering(status, { code, message: "m" }))).toEqual({ ok: false, error });
  });
});

describe("saveBazaFilter", () => {
  it.each([
    ["a name that is not a string", 42, { home: "2,1" }],
    ["no search", "Дома 2.1", null],
    ["a search that is a string", "Дома 2.1", "home=2,1"],
  ])("refuses %s without asking the API", async (_, name, search) => {
    expect(await saveBazaFilter(name, search)).toEqual({ ok: false, error: "invalid" });
    expect(webConfig).not.toHaveBeenCalled();
    expect(apiRequest).not.toHaveBeenCalled();
  });
});
