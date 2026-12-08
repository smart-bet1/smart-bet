import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import type { ApiRequest } from "@smart-bet/web-platform";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Deps,
  feedbackErrorKey,
  getFeedbackReport,
  listFeedback,
  setFeedbackStatus,
} from "./api.ts";

const ADMIN_ORIGIN = "http://127.0.0.1:3002";
const request: ApiRequest = {
  cookie: "session=s",
  origin: ADMIN_ORIGIN,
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

const ID = "0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const REPORT = {
  id: ID,
  createdAt: "2026-12-07T12:00:01.000Z",
  status: "new",
  category: "bug",
  text: "Фильтр сбрасывается",
  author: { id: "u1", email: "ann@example.com" },
  context: {
    url: "/matches?sport=football",
    webUrl: "http://localhost:3000/matches?sport=football",
    filters: { sport: "football" },
    theme: "dark",
    appVersion: "0.0.0+abc1234",
    clientTime: "2026-12-07T12:00:00.000Z",
    truncated: false,
  },
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("listFeedback", () => {
  it("asks for the filtered page with the admin's cookie and address", async () => {
    const fetch = answering(200, { reports: [REPORT], nextCursor: null });
    const search = { status: "in_progress", category: "none" };
    const result = await listFeedback(search, depsWith(fetch));
    expect(result).toEqual({ ok: true, page: { reports: [REPORT], nextCursor: null } });

    const [url, init] = fetch.mock.calls[0] ?? [];
    const sent = new URL(String(url));
    expect(sent.pathname).toBe("/api/admin/feedback");
    expect(Object.fromEntries(sent.searchParams)).toEqual(search);
    const headers = new Headers(init?.headers);
    expect(headers.get("cookie")).toBe("session=s");
    expect(headers.get(FORWARDED_CLIENT_IP_HEADER)).toBe("203.0.113.7");
    expect(init?.method ?? "GET").toBe("GET");
  });

  it.each([{ status: "closed" }, { category: "other" }, { cursor: "nonsense" }])(
    "refuses %j without asking the API",
    async (search) => {
      const fetch = answering(200);
      expect(await listFeedback(search, depsWith(fetch))).toEqual({ ok: false, error: "invalid" });
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("reports a signed-out admin without asking the API", async () => {
    const fetch = answering(200);
    expect(await listFeedback({}, depsWith(fetch, { cookie: "" }))).toEqual({
      ok: false,
      error: "signedOut",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports an answer of another shape as unexpected", async () => {
    const fetch = answering(200, { reports: "nope" });
    expect(await listFeedback({}, depsWith(fetch))).toEqual({ ok: false, error: "unexpected" });
  });

  it("reports a network failure as unavailable", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const result = await listFeedback(
      {},
      depsWith(fetch as unknown as ReturnType<typeof answering>),
    );
    expect(result).toEqual({ ok: false, error: "unavailable" });
  });
});

describe("getFeedbackReport", () => {
  it("reads one report", async () => {
    const fetch = answering(200, REPORT);
    expect(await getFeedbackReport(ID, depsWith(fetch))).toEqual({ ok: true, report: REPORT });
    expect(new URL(String(fetch.mock.calls[0]?.[0])).pathname).toBe(`/api/admin/feedback/${ID}`);
  });

  it("calls an ID that cannot exist not found, without asking the API", async () => {
    const fetch = answering(200, REPORT);
    expect(await getFeedbackReport("../users", depsWith(fetch))).toEqual({
      ok: false,
      error: "notFound",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("names a report the API does not have", async () => {
    const fetch = answering(404, { code: "FEEDBACK_NOT_FOUND", message: "x" });
    expect(await getFeedbackReport(ID, depsWith(fetch))).toEqual({ ok: false, error: "notFound" });
  });
});

describe("setFeedbackStatus", () => {
  it("posts the status as JSON with the browser's Origin", async () => {
    const fetch = answering(200, { id: ID, status: "done" });
    const result = await setFeedbackStatus(
      { id: ID, from: "new", status: "done" },
      depsWith(fetch),
    );
    expect(result).toEqual({ ok: true, status: "done" });

    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(new URL(String(url)).pathname).toBe(`/api/admin/feedback/${ID}/status`);
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ from: "new", status: "done" });
    const headers = new Headers(init?.headers);
    expect(headers.get("origin")).toBe(ADMIN_ORIGIN);
    expect(headers.get("content-type")).toMatch(/^application\/json/);
  });

  it.each([
    { id: ID, from: "new", status: "closed" },
    { id: ID, from: "open", status: "done" },
    { id: "x", from: "new", status: "done" },
  ])("refuses %j without asking the API", async (input) => {
    const fetch = answering(200);
    expect(await setFeedbackStatus(input, depsWith(fetch))).toEqual({
      ok: false,
      error: "invalid",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not send a write without an Origin", async () => {
    const fetch = answering(200);
    const result = await setFeedbackStatus(
      { id: ID, from: "new", status: "done" },
      depsWith(fetch, { origin: null }),
    );
    expect(result).toEqual({ ok: false, error: "unavailable" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [409, "FEEDBACK_STATUS_UNCHANGED", "statusUnchanged"],
    [409, "FEEDBACK_STATUS_CONFLICT", "statusConflict"],
    [404, "FEEDBACK_NOT_FOUND", "notFound"],
  ])("names a %s %s refusal", async (status, code, error) => {
    const fetch = answering(status, { code, message: "x" });
    const input = { id: ID, from: "new", status: "done" };
    expect(await setFeedbackStatus(input, depsWith(fetch))).toEqual({
      ok: false,
      error,
    });
  });
});

describe("feedbackErrorKey", () => {
  it.each([
    [0, null, "unavailable"],
    [500, null, "unavailable"],
    [400, { code: "BAD_REQUEST" }, "invalid"],
    [401, null, "signedOut"],
    [403, { code: "FORBIDDEN" }, "forbidden"],
    [404, { code: "NOT_FOUND" }, "unavailable"],
    [418, null, "unexpected"],
  ])("%s %j → %s", (status, body, key) => {
    expect(feedbackErrorKey(status, body)).toBe(key);
  });
});
