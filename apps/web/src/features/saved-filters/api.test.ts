import type { ApiRequest } from "@smart-bet/web-platform";
import { describe, expect, it, vi } from "vitest";
import { deleteFilter, renameFilter } from "./actions.ts";
import { deleteSavedFilter, listSavedFilters, renameSavedFilter } from "./api.ts";

// The server actions' own dependencies; any call to them would mean the API was asked.
const webConfig = vi.hoisted(() => vi.fn());
const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("../../config.ts", () => ({ webConfig }));
vi.mock("@smart-bet/web-platform/server", async (original) => ({
  ...(await original<typeof import("@smart-bet/web-platform/server")>()),
  apiRequest,
}));

const ID = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";
const request: ApiRequest = {
  cookie: "session=s",
  origin: null,
  clientIp: "203.0.113.7",
  requestId: "r",
};
const writeRequest = { ...request, origin: "http://localhost:3000" };
const FILTER = {
  id: ID,
  name: "Home 2.1",
  mode: "corridor",
  state: { version: 1, filters: { home: "2,1" } },
  createdAt: "2026-12-10T10:00:00.000Z",
  updatedAt: "2026-12-10T10:00:00.000Z",
};

function answering(status: number, body?: unknown) {
  return vi.fn<typeof fetch>(async () =>
    body === undefined ? new Response(null, { status }) : Response.json(body, { status }),
  );
}

const deps = (fetch: typeof globalThis.fetch, req: ApiRequest = writeRequest) => ({
  apiUrl: "http://api.test",
  request: req,
  fetch,
});

describe("listSavedFilters", () => {
  it("reads one page with the cursor, as the browser's user", async () => {
    const page = { filters: [FILTER], nextCursor: null };
    const fetch = answering(200, page);
    const cursor = `2026-12-10T10:00:00.000Z_${ID}`;
    expect(await listSavedFilters(cursor, deps(fetch, request))).toEqual({ ok: true, page });
    const [url, init] = fetch.mock.calls[0] ?? [];
    const sent = new URL(String(url));
    expect(sent.pathname).toBe("/api/saved-filters");
    expect(sent.searchParams.get("cursor")).toBe(cursor);
    expect(new Headers(init?.headers).get("cookie")).toBe("session=s");
  });

  it("reports a refused cursor as a bad link, and a hidden route as unavailable", async () => {
    const refused = answering(400, { code: "BAD_REQUEST", message: "Invalid query" });
    expect(await listSavedFilters("x", deps(refused, request))).toEqual({
      ok: false,
      error: "link",
    });
    const hidden = answering(404, { code: "NOT_FOUND", message: "Not found" });
    expect(await listSavedFilters(undefined, deps(hidden, request))).toEqual({
      ok: false,
      error: "unavailable",
    });
  });
});

describe("renameSavedFilter", () => {
  it("sends the trimmed name as JSON with the browser's Origin", async () => {
    const fetch = answering(200, { ...FILTER, name: "New" });
    expect(await renameSavedFilter({ id: ID, name: "  New " }, deps(fetch))).toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(new URL(String(url)).pathname).toBe(`/api/saved-filters/${ID}`);
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(String(init?.body))).toEqual({ name: "New" });
    expect(new Headers(init?.headers).get("origin")).toBe("http://localhost:3000");
  });

  it("refuses an empty or too long name and an ID that is no filter's, without asking", async () => {
    const fetch = answering(200, FILTER);
    expect(await renameSavedFilter({ id: ID, name: " " }, deps(fetch))).toEqual({
      ok: false,
      error: "invalid",
    });
    expect(await renameSavedFilter({ id: ID, name: "x".repeat(101) }, deps(fetch))).toEqual({
      ok: false,
      error: "invalid",
    });
    expect(await renameSavedFilter({ id: "../x", name: "New" }, deps(fetch))).toEqual({
      ok: false,
      error: "notFound",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("maps the API's refusals: a name, a filter not the user's", async () => {
    const invalid = answering(400, { code: "BAD_REQUEST", message: "Invalid body" });
    expect(await renameSavedFilter({ id: ID, name: "New" }, deps(invalid))).toEqual({
      ok: false,
      error: "invalid",
    });
    const missing = answering(404, { code: "SAVED_FILTER_NOT_FOUND", message: "No such filter" });
    expect(await renameSavedFilter({ id: ID, name: "New" }, deps(missing))).toEqual({
      ok: false,
      error: "notFound",
    });
  });

  it("sends no write without the browser's Origin", async () => {
    const fetch = answering(200, FILTER);
    expect(await renameSavedFilter({ id: ID, name: "New" }, deps(fetch, request))).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("deleteSavedFilter", () => {
  it("sends DELETE marked as JSON, as the API takes writes, with the browser's Origin", async () => {
    const fetch = answering(204);
    expect(await deleteSavedFilter({ id: ID }, deps(fetch))).toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(new URL(String(url)).pathname).toBe(`/api/saved-filters/${ID}`);
    expect(init?.method).toBe("DELETE");
    const headers = new Headers(init?.headers);
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("origin")).toBe("http://localhost:3000");
  });

  it("reports a filter the user does not have as not found", async () => {
    const fetch = answering(404, { code: "SAVED_FILTER_NOT_FOUND", message: "No such filter" });
    expect(await deleteSavedFilter({ id: ID }, deps(fetch))).toEqual({
      ok: false,
      error: "notFound",
    });
  });
});

describe("the server actions", () => {
  it.each([
    ["a rename without string arguments", () => renameFilter(ID, { name: "x" }), "invalid"],
    ["a rename of no string ID", () => renameFilter(42, "New"), "notFound"],
    ["a delete of no string ID", () => deleteFilter({ id: ID }), "notFound"],
  ])("refuse %s before asking the API", async (_, act, error) => {
    expect(await act()).toEqual({ ok: false, error });
    expect(webConfig).not.toHaveBeenCalled();
    expect(apiRequest).not.toHaveBeenCalled();
  });
});
