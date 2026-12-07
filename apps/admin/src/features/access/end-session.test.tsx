import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

// The server renderer runs no effects; this one runs each effect at once, as the browser would
// after mounting.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useEffect: (effect: () => void) => {
    effect();
  },
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

const { EndSession } = await import("./end-session.tsx");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("EndSession", () => {
  it("posts one sign-out through the admin app's own /api/auth", async () => {
    const get = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({}));
    vi.stubGlobal("fetch", get);

    const html = renderToStaticMarkup(<EndSession />);

    expect(get).toHaveBeenCalledOnce();
    const [url, init] = get.mock.calls[0] ?? [];
    expect(url).toBe("/api/auth/sign-out");
    expect(init?.method).toBe("POST");
    // Nothing claims the session ended before the API said so.
    expect(html).not.toContain("notices.sessionEnded");
  });
});
