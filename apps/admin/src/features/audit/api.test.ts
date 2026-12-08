import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import type { ApiRequest } from "@smart-bet/web-platform";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auditErrorKey, type Deps, listAudit } from "./api.ts";

const request: ApiRequest = {
  cookie: "session=s",
  origin: "http://127.0.0.1:3002",
  clientIp: "203.0.113.7",
  requestId: "req-1",
};

const answering = (status: number, body: unknown = {}) =>
  vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json(body, { status }));

const depsWith = (fetch: ReturnType<typeof answering>, overrides: Partial<ApiRequest> = {}) =>
  ({
    apiUrl: "http://api.test:3001",
    request: { ...request, ...overrides },
    fetch: fetch as unknown as typeof globalThis.fetch,
  }) satisfies Deps;

const RECORD = {
  id: "0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  at: "2026-12-07T12:00:00.000Z",
  actor: null,
  action: "user.blocked",
  target: { type: "user", id: "u1", email: null },
  before: { blockedAt: null },
  after: { blockedAt: "2026-12-07T12:00:00.000Z" },
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("listAudit", () => {
  it("asks for the filtered page with the admin's cookie and address", async () => {
    const fetch = answering(200, { records: [RECORD], nextCursor: null });
    const search = { action: "user.blocked", actor: "boss@example.com", from: "2026-12-01" };
    const result = await listAudit(search, depsWith(fetch));
    expect(result).toEqual({ ok: true, page: { records: [RECORD], nextCursor: null } });

    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0] ?? [];
    const sent = new URL(String(url));
    expect(sent.pathname).toBe("/api/admin/audit");
    expect(Object.fromEntries(sent.searchParams)).toEqual(search);
    const headers = new Headers(init?.headers);
    expect(headers.get("cookie")).toBe("session=s");
    expect(headers.get(FORWARDED_CLIENT_IP_HEADER)).toBe("203.0.113.7");
    expect(init?.method ?? "GET").toBe("GET");
  });

  it.each([
    { action: "user.deleted" },
    { from: "2026-12-02", to: "2026-12-01" },
    { cursor: "nonsense" },
  ])("refuses %j without asking the API", async (search) => {
    const fetch = answering(200);
    expect(await listAudit(search, depsWith(fetch))).toEqual({ ok: false, error: "invalid" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("is signed out without a cookie", async () => {
    const fetch = answering(200);
    expect(await listAudit({}, depsWith(fetch, { cookie: "" }))).toEqual({
      ok: false,
      error: "signedOut",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports a missing client address as unavailable", async () => {
    const fetch = answering(200);
    expect(await listAudit({}, depsWith(fetch, { clientIp: null }))).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports an answer of another shape as unexpected", async () => {
    expect(await listAudit({}, depsWith(answering(200, { rows: [] })))).toEqual({
      ok: false,
      error: "unexpected",
    });
  });

  it("reports a network error as unavailable", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const deps = {
      ...depsWith(answering(200)),
      fetch: fetch as unknown as typeof globalThis.fetch,
    };
    expect(await listAudit({}, deps)).toEqual({ ok: false, error: "unavailable" });
  });

  it("sends no filter that was not given", async () => {
    const fetch = answering(200, { records: [], nextCursor: null });
    await listAudit({}, depsWith(fetch));
    expect(new URL(String(fetch.mock.calls[0]?.[0])).search).toBe("");
  });

  it("maps the API's refusals", async () => {
    expect(await listAudit({}, depsWith(answering(403)))).toEqual({
      ok: false,
      error: "forbidden",
    });
  });
});

describe("auditErrorKey", () => {
  it.each([
    [0, "unavailable"],
    [400, "invalid"],
    [401, "signedOut"],
    [403, "forbidden"],
    [404, "unavailable"],
    [409, "unexpected"],
    [503, "unavailable"],
  ])("%i → %s", (status, key) => {
    expect(auditErrorKey(status)).toBe(key);
  });
});
