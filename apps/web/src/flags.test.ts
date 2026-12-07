import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);
vi.mock("next/navigation", () => ({ notFound }));

const { createFlagReader, hideUnlessOn } = await import("./flags.ts");

const api = "http://api.test";
const respond = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  notFound.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("hideUnlessOn", () => {
  it("renders not found while the flag is off", async () => {
    const reader = createFlagReader({ apiUrl: api, fetch: respond({ newBacktestEngine: false }) });
    await expect(hideUnlessOn(reader, "newBacktestEngine")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledOnce();
  });

  it("renders the page while the flag is on", async () => {
    const reader = createFlagReader({ apiUrl: api, fetch: respond({ newBacktestEngine: true }) });
    await hideUnlessOn(reader, "newBacktestEngine");
    expect(notFound).not.toHaveBeenCalled();
  });

  it("hides the page when the API cannot answer", async () => {
    const reader = createFlagReader({ apiUrl: api, fetch: respond({ code: "X" }, 500) });
    await expect(hideUnlessOn(reader, "newBacktestEngine")).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("createFlagReader", () => {
  it("asks the API's GET /flags through the typed client", async () => {
    const fetch = respond({});
    await createFlagReader({ apiUrl: api, fetch }).isOn("newBacktestEngine");
    expect(fetch).toHaveBeenCalledWith(
      `${api}/flags`,
      expect.objectContaining({
        method: "GET",
        cache: "no-store",
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it("sends a fresh x-request-id with each API call, so the API logs can be matched", async () => {
    let clock = 0;
    const fetch = respond({});
    const reader = createFlagReader({ apiUrl: api, fetch, now: () => clock });

    await reader.isOn("newBacktestEngine");
    clock = 30_000;
    await reader.isOn("newBacktestEngine");

    const ids = fetch.mock.calls.map((call) =>
      new Headers((call as unknown as [URL, RequestInit])[1].headers).get("x-request-id"),
    );
    expect(ids).toHaveLength(2);
    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids[1]).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it("caches values for 30 seconds", async () => {
    let clock = 0;
    const fetch = respond({ newBacktestEngine: true });
    const reader = createFlagReader({ apiUrl: api, fetch, now: () => clock });

    await reader.isOn("newBacktestEngine");
    clock = 29_999;
    await reader.isOn("newBacktestEngine");
    expect(fetch).toHaveBeenCalledTimes(1);

    clock = 30_000;
    await reader.isOn("newBacktestEngine");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("shares one API call between concurrent requests", async () => {
    const fetch = respond({ newBacktestEngine: true });
    const reader = createFlagReader({ apiUrl: api, fetch, now: () => 0 });

    await Promise.all([reader.isOn("newBacktestEngine"), reader.isOn("newBacktestEngine")]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("gives up on an API that hangs and treats every flag as off", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(
      (_url: URL | RequestInfo, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    const answer = createFlagReader({ apiUrl: api, fetch }).isOn("newBacktestEngine");

    await vi.advanceTimersByTimeAsync(2_000);
    expect(await answer).toBe(false);
  });

  it("does not cache a failure", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ newBacktestEngine: true })));
    const reader = createFlagReader({ apiUrl: api, fetch, now: () => 0 });

    expect(await reader.isOn("newBacktestEngine")).toBe(false);
    expect(await reader.isOn("newBacktestEngine")).toBe(true);
  });

  it("treats a malformed answer as every flag off", async () => {
    const reader = createFlagReader({ apiUrl: api, fetch: respond({ newBacktestEngine: "yes" }) });
    expect(await reader.isOn("newBacktestEngine")).toBe(false);
  });
});
