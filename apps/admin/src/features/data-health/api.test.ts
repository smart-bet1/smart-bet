import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import type { ApiRequest } from "@smart-bet/web-platform";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Deps, dataHealthErrorKey, getDataHealth } from "./api.ts";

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

const REPORT = {
  asOf: "2026-12-10T12:00:00.000Z",
  todayFrom: "2026-12-10T00:00:00.000Z",
  jobs: [
    {
      name: "fixtures.import-collected-odds",
      registered: true,
      lastSuccess: { at: "2026-12-10T11:10:02.000Z", durationMs: 2000 },
      lastFailure: null,
      nextRunAt: "2026-12-10T12:10:00.000Z",
    },
  ],
  counts: { fixtures: 3, prices: 30, results: 2, fixturesToday: 1, resultsToday: 1 },
  imports: {
    today: { imported: 1, rejected: 0 },
    total: { imported: 5, rejected: 1 },
    latestRefusals: [
      {
        captureId: "42",
        at: "2026-12-09T10:00:00.000Z",
        reason: "no kickoff",
        retryable: false,
        issues: null,
      },
    ],
  },
  freshness: {
    newestImportAt: "2026-12-10T11:10:02.000Z",
    staleAfterSeconds: 10_800,
    stale: false,
  },
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("getDataHealth", () => {
  it("asks for the report with the admin's cookie and address", async () => {
    const fetch = answering(200, REPORT);
    expect(await getDataHealth(depsWith(fetch))).toEqual({ ok: true, report: REPORT });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(new URL(String(url)).pathname).toBe("/api/admin/data-health");
    const headers = new Headers(init?.headers);
    expect(headers.get("cookie")).toBe("session=s");
    expect(headers.get(FORWARDED_CLIENT_IP_HEADER)).toBe("203.0.113.7");
  });

  it("is signed out without a cookie, without asking the API", async () => {
    const fetch = answering(200, REPORT);
    expect(await getDataHealth(depsWith(fetch, { cookie: "" }))).toEqual({
      ok: false,
      error: "signedOut",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports a refusal and an unreadable answer", async () => {
    expect(await getDataHealth(depsWith(answering(403, { code: "FORBIDDEN" })))).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect(await getDataHealth(depsWith(answering(200, { jobs: "nope" })))).toEqual({
      ok: false,
      error: "unexpected",
    });
  });
});

describe("dataHealthErrorKey", () => {
  it.each([
    [0, "unavailable"],
    [401, "signedOut"],
    [403, "forbidden"],
    [404, "unavailable"],
    [500, "unavailable"],
    [418, "unexpected"],
  ] as const)("maps %d to %s", (status, key) => {
    expect(dataHealthErrorKey(status)).toBe(key);
  });
});
