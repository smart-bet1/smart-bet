import { FORWARDED_CLIENT_IP_HEADER } from "@smart-bet/contracts";
import type { ApiRequest } from "@smart-bet/web-platform";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { changeAccess, type Deps, invite, listUsers, resendInvite, setBlocked } from "./api.ts";

const request: ApiRequest = {
  cookie: "session=s",
  origin: "http://127.0.0.1:3002",
  clientIp: "203.0.113.7",
  requestId: "req-1",
};

const INVITE_ID = "6f1c1c1e-6a3e-4c1b-9a51-1f0e7d3c2b10";

const answering = (status: number, body: unknown = {}) =>
  vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json(body, { status }));

const depsWith = (fetch: ReturnType<typeof answering>, overrides: Partial<ApiRequest> = {}) =>
  ({
    apiUrl: "http://api.test:3001",
    request: { ...request, ...overrides },
    fetch: fetch as unknown as typeof globalThis.fetch,
  }) satisfies Deps;

// Calls refused before the API is asked use these.
const neverCalled = answering(200);
const deps = depsWith(neverCalled);

/** The single call the fetch stub got: its URL, method, headers and JSON body. */
const sent = (fetch: ReturnType<typeof answering>) => {
  expect(fetch).toHaveBeenCalledOnce();
  const [url, init] = fetch.mock.calls[0] ?? [];
  return {
    url: new URL(String(url)),
    method: init?.method,
    headers: new Headers(init?.headers),
    body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
  };
};

const writes = [
  {
    name: "invite",
    run: (deps: Deps) => invite({ email: "ann@example.com", accessUntil: "2027-01-31" }, deps),
    path: "/api/admin/invites",
    body: { email: "ann@example.com", accessUntil: "2027-01-31" },
    ok: 201,
  },
  {
    name: "resend",
    run: (deps: Deps) => resendInvite({ id: INVITE_ID, accessUntil: "2027-02-28" }, deps),
    path: `/api/admin/invites/${INVITE_ID}/resend`,
    body: { accessUntil: "2027-02-28" },
    ok: 200,
  },
  {
    name: "set the last day",
    run: (deps: Deps) => changeAccess({ id: "u1", change: { until: "2027-03-31" } }, deps),
    path: "/api/admin/users/u1/access",
    body: { until: "2027-03-31" },
    ok: 200,
  },
  {
    name: "end access",
    run: (deps: Deps) => changeAccess({ id: "u1", change: { end: true } }, deps),
    path: "/api/admin/users/u1/access",
    body: { end: true },
    ok: 200,
  },
  {
    name: "block",
    run: (deps: Deps) => setBlocked({ id: "u1", blocked: true }, deps),
    path: "/api/admin/users/u1/block",
    body: undefined,
    ok: 200,
  },
  {
    name: "unblock",
    run: (deps: Deps) => setBlocked({ id: "u1", blocked: false }, deps),
    path: "/api/admin/users/u1/unblock",
    body: undefined,
    ok: 200,
  },
] as const;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the writes", () => {
  it.each(writes)(
    "$name posts JSON with the cookie, the browser's Origin, client IP and request ID",
    async ({ run, path, body, ok }) => {
      const fetch = answering(ok, { id: "u1", accessUntil: "2027-04-01T00:00:00.000Z" });
      expect((await run(depsWith(fetch))).ok).toBe(true);

      const call = sent(fetch);
      expect(call.url.origin).toBe("http://api.test:3001");
      expect(call.url.pathname).toBe(path);
      expect(call.method).toBe("POST");
      expect(call.headers.get("content-type")).toMatch(/^application\/json/);
      expect(call.headers.get("cookie")).toBe("session=s");
      expect(call.headers.get("origin")).toBe("http://127.0.0.1:3002");
      expect(call.headers.get(FORWARDED_CLIENT_IP_HEADER)).toBe("203.0.113.7");
      expect(call.headers.get("x-request-id")).toBe("req-1");
      expect(call.body).toEqual(body);
    },
  );

  it.each(writes)("$name maps the API's error code to a message key", async ({ run }) => {
    const result = await run(depsWith(answering(409, { code: "ACCOUNT_EXISTS", message: "x" })));
    expect(result).toEqual({ ok: false, error: "accountExists" });
  });

  it.each(writes)(
    "$name counts a missing cookie as signed out, asking nothing",
    async ({ run }) => {
      const fetch = answering(200);
      expect(await run(depsWith(fetch, { cookie: "" }))).toEqual({ ok: false, error: "signedOut" });
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each(
    writes.flatMap((write) => [
      { ...write, missing: "Origin", request: { origin: null } },
      { ...write, missing: "client address", request: { clientIp: null } },
    ]),
  )("$name without the $missing is a logged configuration fault", async ({ run, request }) => {
    const fetch = answering(200);
    expect(await run(depsWith(fetch, request))).toEqual({ ok: false, error: "unavailable" });
    expect(fetch).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("not sent"));
  });

  it.each(writes)("$name reports a network error as unavailable", async ({ run }) => {
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const deps = {
      ...depsWith(answering(200)),
      fetch: fetch as unknown as typeof globalThis.fetch,
    };
    expect(await run(deps)).toEqual({ ok: false, error: "unavailable" });
  });

  it.each([
    ["an invite to a bad address", () => invite({ email: "ann", accessUntil: "2027-01-31" }, deps)],
    [
      "an invite without a day",
      () => invite({ email: "ann@example.com", accessUntil: "31.01.2027" }, deps),
    ],
    ["a resend without a day", () => resendInvite({ id: INVITE_ID, accessUntil: "" }, deps)],
    [
      "a resend of a crafted ID",
      () => resendInvite({ id: "../users", accessUntil: "2027-01-31" }, deps),
    ],
    ["a new day that is no day", () => changeAccess({ id: "u1", change: { until: "x" } }, deps)],
    ["a block of a crafted ID", () => setBlocked({ id: "../invites", blocked: true }, deps)],
    [
      "an access change of a non-string ID",
      () => changeAccess({ id: 7 as unknown as string, change: { end: true } }, deps),
    ],
  ])("refuses %s without asking the API", async (_case, run) => {
    expect(await run()).toEqual({ ok: false, error: "invalid" });
    expect(neverCalled).not.toHaveBeenCalled();
  });

  it("returns the new access-until instant of an access change", async () => {
    const fetch = answering(200, { id: "u1", accessUntil: "2027-04-01T00:00:00.000Z" });
    expect(
      await changeAccess({ id: "u1", change: { until: "2027-03-31" } }, depsWith(fetch)),
    ).toEqual({ ok: true, accessUntil: "2027-04-01T00:00:00.000Z" });
  });
});

describe("listUsers", () => {
  const page = {
    users: [
      {
        id: "u1",
        email: "ann@example.com",
        role: "user",
        accessUntil: "2027-01-01T00:00:00.000Z",
        status: "active",
        expiresAt: null,
        invitedBy: "admin@example.com",
        createdAt: "2026-12-01T10:00:00.000Z",
        blockedAt: null,
        lastSignInAt: null,
      },
    ],
    nextCursor: "2026-12-01T10:00:00.000Z_u1",
  };

  it("reads a page after the cursor with the cookie, as a page render sends no Origin", async () => {
    const fetch = answering(200, page);
    const render = depsWith(fetch, { origin: null });
    expect(await listUsers("2026-12-02T10:00:00.000Z_u2", render)).toEqual({
      ok: true,
      page,
    });
    const call = sent(fetch);
    expect(call.url.pathname).toBe("/api/admin/users");
    expect(call.url.searchParams.get("cursor")).toBe("2026-12-02T10:00:00.000Z_u2");
    expect(call.method).toBe("GET");
    expect(call.headers.get("cookie")).toBe("session=s");
    expect(call.headers.has("origin")).toBe(false);
  });

  it("reads the first page without a cursor", async () => {
    const fetch = answering(200, page);
    await listUsers(undefined, depsWith(fetch));
    expect(sent(fetch).url.search).toBe("");
  });

  it("without a client address is the same logged configuration fault as a write", async () => {
    const fetch = answering(200, page);
    expect(await listUsers(undefined, depsWith(fetch, { clientIp: null }))).toEqual({
      ok: false,
      error: "unavailable",
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("not sent"));
  });

  it.each([
    [400, { code: "BAD_REQUEST" }, "invalid"],
    [403, { code: "FORBIDDEN" }, "forbidden"],
    [500, {}, "unavailable"],
    [200, { users: "no" }, "unexpected"],
  ] as const)("maps %i %j to %s", async (status, body, error) => {
    expect(await listUsers(undefined, depsWith(answering(status, body)))).toEqual({
      ok: false,
      error,
    });
  });
});
