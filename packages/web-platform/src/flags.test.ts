import { beforeEach, describe, expect, it, vi } from "vitest";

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
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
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
  it("asks the API's GET /flags", async () => {
    const { signal } = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(signal);
    const fetch = respond({});
    await createFlagReader({ apiUrl: api, fetch }).isOn("newBacktestEngine");
    expect(timeout).toHaveBeenCalledExactlyOnceWith(2_000);
    expect(fetch).toHaveBeenCalledWith(
      new URL("/flags", api),
      expect.objectContaining({ cache: "no-store", signal }),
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
    const controller = new AbortController();
    const timeout = vi.fn(() => controller.signal);
    const fetch = vi.fn(
      (_url: URL | RequestInfo, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
        }),
    );
    const answer = createFlagReader({ apiUrl: api, fetch, timeout }).isOn("newBacktestEngine");

    expect(timeout).toHaveBeenCalledWith(2_000);
    expect(fetch).toHaveBeenCalledWith(
      new URL("/flags", api),
      expect.objectContaining({ signal: controller.signal }),
    );
    controller.abort(new DOMException("API timed out", "TimeoutError"));
    expect(await answer).toBe(false);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("(TimeoutError, requestId "));
  });

  it("with the API down, asks it and warns once per 30 seconds, in one line", async () => {
    let clock = 0;
    const refused = new TypeError("fetch failed", {
      cause: Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:3001"), {
        code: "ECONNREFUSED",
      }),
    });
    const fetch = vi.fn().mockRejectedValue(refused);
    const reader = createFlagReader({ apiUrl: api, fetch, now: () => clock });

    await Promise.all([reader.isOn("newBacktestEngine"), reader.isOn("newBacktestEngine")]);
    for (let i = 0; i < 8; i++) {
      clock += 3_000;
      expect(await reader.isOn("newBacktestEngine")).toBe(false);
    }

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledOnce();
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /^flags unavailable \(ECONNREFUSED, requestId [0-9a-f-]{36}\); every flag counts as off for 30 s$/,
      ),
    );
  });

  it("names the HTTP status when the API answers with an error", async () => {
    const reader = createFlagReader({ apiUrl: api, fetch: respond({ code: "X" }, 503) });
    await reader.isOn("newBacktestEngine");
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("(HTTP 503, requestId "));
  });

  it("asks again after 30 seconds and logs one line when the API is back", async () => {
    let clock = 0;
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockImplementation(async () => new Response(JSON.stringify({ newBacktestEngine: true })));
    const reader = createFlagReader({ apiUrl: api, fetch, now: () => clock });

    expect(await reader.isOn("newBacktestEngine")).toBe(false);
    clock = 30_000;
    expect(await reader.isOn("newBacktestEngine")).toBe(true);
    clock = 60_000;
    expect(await reader.isOn("newBacktestEngine")).toBe(true);

    expect(fetch).toHaveBeenCalledTimes(3);
    expect(console.warn).toHaveBeenCalledOnce();
    expect(console.info).toHaveBeenCalledOnce();
    expect(console.info).toHaveBeenCalledWith(
      expect.stringMatching(/^flags available again \(requestId [0-9a-f-]{36}\)$/),
    );
  });

  it("treats a malformed answer as every flag off", async () => {
    const fetch = respond({ newBacktestEngine: "yes" });
    const reader = createFlagReader({ apiUrl: api, fetch, now: () => 0 });
    expect(await reader.isOn("newBacktestEngine")).toBe(false);
    expect(await reader.isOn("newBacktestEngine")).toBe(false);
    expect(fetch).toHaveBeenCalledOnce();
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("(malformed answer, requestId "),
    );
  });
});
