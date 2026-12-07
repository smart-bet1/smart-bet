import { afterEach, describe, expect, it, vi } from "vitest";
import { SignedInFeedback } from "./signed-in-feedback.tsx";

// The real getSession against an API that never answers: its 2 s timeout ends the call, and the
// layout's button is hidden instead of the page hanging or failing.

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ toString: () => "better-auth.session_token=t" }),
  headers: async () => new Headers(),
}));
vi.mock("../flags.ts", () => ({ isWebFlagOn: async () => true }));
vi.mock("../config.ts", () => ({
  webConfig: () => ({ apiUrl: "http://api.test:3001", clientIp: { kind: "local" } }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("SignedInFeedback with an API that never answers", () => {
  it("gives up on the session after 2 s and shows no button", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const signals: AbortSignal[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: unknown, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            const signal = init?.signal;
            if (!signal) return;
            signals.push(signal);
            signal.addEventListener("abort", () => reject(signal.reason));
          }),
      ),
    );

    const started = performance.now();
    expect(await SignedInFeedback()).toBeNull();
    const elapsed = performance.now() - started;

    expect(signals).toHaveLength(1);
    expect(signals[0]?.reason).toMatchObject({ name: "TimeoutError" });
    expect(elapsed).toBeGreaterThanOrEqual(1_900);
    expect(elapsed).toBeLessThan(4_000);
    expect(errors).toHaveBeenCalledOnce();
  });
});
