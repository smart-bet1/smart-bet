import { type BetaOverview, FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import { describe, expect, it, vi } from "vitest";
import { getBetaOverview } from "./api.ts";

const request = {
  cookie: "session=s",
  origin: "http://127.0.0.1:3002",
  clientIp: "203.0.113.7",
  requestId: "beta-req",
};

const data = {
  freshness: { status: "available", value: { newestImportAt: null, stale: true } },
  signedIn: { status: "available", value: 2 },
  pendingInvites: { status: "available", value: 0 },
  newFeedback: { status: "unavailable" },
  appliedFilters: { status: "available", value: 0 },
} satisfies BetaOverview;

const respond = (status: number, body: unknown) =>
  vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json(body, { status }));

describe("getBetaOverview", () => {
  it("reads the exact endpoint with the admin cookie and preserves mixed-source results", async () => {
    const fetch = respond(200, data);
    expect(await getBetaOverview({ apiUrl: "http://api.test", request, fetch })).toEqual({
      ok: true,
      data,
    });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(new URL(String(url)).pathname).toBe("/api/admin/beta-overview");
    expect(init?.method).toBe("GET");
    expect(init?.cache).toBe("no-store");
    const headers = new Headers(init?.headers);
    expect(headers.get("cookie")).toBe(request.cookie);
    expect(headers.get(FORWARDED_CLIENT_IP_HEADER)).toBe(request.clientIp);
  });

  it("keeps the four existing sources when an older API omits the fifth", async () => {
    const { appliedFilters: _omitted, ...legacy } = data;
    const fetch = respond(200, legacy);
    expect(await getBetaOverview({ apiUrl: "http://api.test", request, fetch })).toEqual({
      ok: true,
      data: { ...legacy, appliedFilters: { status: "unavailable" } },
    });
  });

  it("accepts applied filters being independently unavailable", async () => {
    const unavailable = {
      ...data,
      appliedFilters: { status: "unavailable" },
    } satisfies BetaOverview;
    const fetch = respond(200, unavailable);
    expect(await getBetaOverview({ apiUrl: "http://api.test", request, fetch })).toEqual({
      ok: true,
      data: unavailable,
    });
  });

  it("rejects a malformed applied-filter metric instead of rendering a bogus count", async () => {
    using _log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = respond(200, { ...data, appliedFilters: { status: "available", value: -1 } });
    expect(await getBetaOverview({ apiUrl: "http://api.test", request, fetch })).toEqual({
      ok: false,
      error: "unexpected",
    });
  });
});
