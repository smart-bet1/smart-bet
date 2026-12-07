import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The server renderer runs no effects and keeps no state between renders: this runs each effect
// at once, as the browser would after mounting, and records the state the component sets.
const state = vi.hoisted(() => ({ current: "pending", set: vi.fn() }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useEffect: (effect: () => void) => {
    effect();
  },
  useState: () => [state.current, state.set],
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

const { EndSession } = await import("./end-session.tsx");

const answering = (status: number) =>
  vi.fn(async (_url: string, _init?: RequestInit) => Response.json({}, { status }));

/** Lets the sign-out call and its handler finish. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  state.current = "pending";
  state.set.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("EndSession", () => {
  it("posts one sign-out through the admin app's own /api/auth, claiming nothing yet", async () => {
    const get = answering(200);
    vi.stubGlobal("fetch", get);

    const html = renderToStaticMarkup(<EndSession />);
    await settled();

    expect(get).toHaveBeenCalledOnce();
    const [url, init] = get.mock.calls[0] ?? [];
    expect(url).toBe("/api/auth/sign-out");
    expect(init?.method).toBe("POST");
    expect(html).toBe("");
    expect(state.set).toHaveBeenCalledWith("ended");
  });

  it("records a failed sign-out as failed", async () => {
    vi.stubGlobal("fetch", answering(500));
    renderToStaticMarkup(<EndSession />);
    await settled();
    expect(state.set).toHaveBeenCalledWith("failed");
  });

  it.each([
    ["ended", "notices.sessionEnded"],
    ["failed", "errors.unexpected"],
  ])("says so once the sign-out has %s", (current, key) => {
    vi.stubGlobal("fetch", answering(200));
    state.current = current;
    expect(renderToStaticMarkup(<EndSession />)).toContain(key);
  });
});
