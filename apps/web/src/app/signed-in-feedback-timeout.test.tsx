import { describe, expect, it, vi } from "vitest";
import { SignedInFeedback } from "./signed-in-feedback.tsx";

const timeout = vi.hoisted(() => vi.fn<(ms: number) => AbortSignal>());
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ toString: () => "better-auth.session_token=t" }),
  headers: async () => new Headers(),
}));
vi.mock("../flags.ts", () => ({ isWebFlagOn: async () => true }));
vi.mock("../config.ts", () => ({
  webConfig: () => ({ apiUrl: "http://api.test:3001", clientIp: { kind: "local" } }),
}));

// Keep the real session read and replace only its timeout source.
vi.mock(import("@smart-bet/web-platform/server"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    readSession: (settings: Parameters<typeof actual.readSession>[0]) =>
      actual.readSession(settings, timeout),
  };
});

describe("SignedInFeedback with an API that never answers", () => {
  it.each(["TimeoutError", "AbortError"])("hides the button on %s", async (name) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const controller = new AbortController();
    const reason = new DOMException("Session request aborted", name);
    timeout.mockClear().mockReturnValue(controller.signal);
    const fetch = vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal !== controller.signal) throw new Error("Missing the injected signal");
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
          controller.abort(reason);
        }),
    );
    vi.stubGlobal("fetch", fetch);

    expect(await SignedInFeedback()).toBeNull();

    expect(timeout).toHaveBeenCalledWith(2_000);
    expect(fetch).toHaveBeenCalledOnce();
    expect(errors).toHaveBeenCalledOnce();
    expect(errors).toHaveBeenCalledWith(
      "feedback button hidden: the session is unavailable",
      reason,
    );
  });
});
