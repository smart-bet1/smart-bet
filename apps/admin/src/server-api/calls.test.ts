import type { ApiRequest } from "@smart-bet/web-platform";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiCalls } from "./calls.ts";

const request: ApiRequest = {
  cookie: "session=s",
  origin: "http://127.0.0.1:3002",
  clientIp: "203.0.113.7",
  requestId: "req-1",
};

type Key = "signedOut" | "gone" | "unavailable" | "unexpected";

/** A feature's own mapping: one refusal code of its own, the rest as every feature has them. */
const errorKey = (status: number, body: unknown): Key => {
  if (status === 0 || status >= 500) return "unavailable";
  if (status === 401) return "signedOut";
  if (typeof body === "object" && body !== null && "code" in body && body.code === "GONE")
    return "gone";
  return "unexpected";
};

const { failed, refusal, calling, readBody } = apiCalls(errorKey);

const answer = (status: number, json: () => Promise<unknown>) => ({
  ok: status >= 200 && status < 300,
  status,
  json,
});

const done = { ok: true as const };

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("calling", () => {
  it("passes the read headers and request options to the call", async () => {
    const run = vi.fn(async () => done);
    expect(await calling("GET /x", request, "read", run)).toEqual(done);
    const [options] = run.mock.calls[0] as unknown as [{ headers: object; init: RequestInit }];
    expect(options.headers).toMatchObject({ cookie: "session=s", "x-request-id": "req-1" });
    expect(options.headers).toHaveProperty("origin", "http://127.0.0.1:3002");
    expect(options.init.cache).toBe("no-store");
    expect(options.init.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    { kind: "read", ms: 2_000 },
    { kind: "write", ms: 10_000 },
  ] as const)("gives a $kind $ms ms before it times out", async ({ kind, ms }) => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    let init: RequestInit | undefined;
    await calling("X /x", request, kind, async (options) => {
      init = options.init;
      return done;
    });
    expect(timeout).toHaveBeenCalledExactlyOnceWith(ms);
    expect(init?.cache).toBe("no-store");
    expect(init?.signal).toBe(timeout.mock.results[0]?.value);
  });

  it("reports a timed-out call as unavailable", async () => {
    const run = async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    };
    expect(await calling("POST /x", request, "write", run)).toEqual(failed("unavailable"));
    expect(console.error).toHaveBeenCalledWith(
      "POST /x failed (requestId req-1)",
      expect.any(DOMException),
    );
  });

  it("reports a network failure as unavailable", async () => {
    const run = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await calling("GET /x", request, "read", run)).toEqual(failed("unavailable"));
    expect(console.error).toHaveBeenCalledWith(
      "GET /x failed (requestId req-1)",
      expect.any(TypeError),
    );
  });

  it("counts a missing cookie as signed out, asking nothing", async () => {
    const run = vi.fn(async () => done);
    const result = await calling("GET /x", { ...request, cookie: "" }, "read", run);
    expect(result).toEqual(failed("signedOut"));
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    { kind: "read", missing: { clientIp: null } },
    { kind: "write", missing: { clientIp: null } },
    { kind: "write", missing: { origin: null } },
  ] as const)(
    "logs a $kind without $missing as a configuration fault",
    async ({ kind, missing }) => {
      const run = vi.fn(async () => done);
      expect(await calling("X /x", { ...request, ...missing }, kind, run)).toEqual(
        failed("unavailable"),
      );
      expect(run).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalledWith(
        "X /x not sent: no client address or Origin (requestId req-1)",
      );
    },
  );

  it("sends a read without the Origin", async () => {
    const run = vi.fn(async () => done);
    expect(await calling("GET /x", { ...request, origin: null }, "read", run)).toEqual(done);
  });
});

describe("refusal", () => {
  it("maps the answer's code with the feature's own mapping, logging nothing", async () => {
    const res = answer(409, async () => ({ code: "GONE" }));
    expect(await refusal(res, "POST /x", "req-1")).toEqual(failed("gone"));
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([
    { status: 503, error: "unavailable" },
    { status: 418, error: "unexpected" },
  ] as const)("logs a $status the admin cannot act on", async ({ status, error }) => {
    const res = answer(status, async () => ({}));
    expect(await refusal(res, "POST /x", "req-1")).toEqual(failed(error));
    expect(console.error).toHaveBeenCalledWith(`POST /x answered ${status} (requestId req-1)`);
  });

  it("maps an answer whose body is not JSON by its status", async () => {
    const res = answer(401, () => Promise.reject(new SyntaxError("not JSON")));
    expect(await refusal(res, "GET /x", "req-1")).toEqual(failed("signedOut"));
  });
});

describe("readBody", () => {
  /** Accepts `{ id: string }` only, as a contract schema would. */
  const schema = {
    safeParse: (value: unknown) =>
      typeof value === "object" && value !== null && "id" in value && typeof value.id === "string"
        ? { success: true as const, data: { id: value.id } }
        : { success: false as const },
  };

  it("reads a body of the expected shape", async () => {
    const res = answer(200, async () => ({ id: "a" }));
    expect(await readBody(res, schema, "GET /x", "req-1")).toEqual({ ok: true, data: { id: "a" } });
  });

  it.each([
    ["another shape", async () => ({ id: 1 })],
    ["a malformed body", () => Promise.reject(new SyntaxError("Unexpected token"))],
  ])("logs %s and reports it as unexpected", async (_name, json) => {
    const res = answer(200, json);
    expect(await readBody(res, schema, "GET /x", "req-1")).toEqual(failed("unexpected"));
    expect(console.error).toHaveBeenCalledWith("GET /x answered another shape (requestId req-1)");
  });
});
