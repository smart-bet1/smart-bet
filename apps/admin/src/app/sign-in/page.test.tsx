import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
const EndSession = vi.hoisted(() => vi.fn(() => null));
vi.mock("../../features/access/end-session.tsx", () => ({ EndSession }));

const { default: SignInPage } = await import("./page.tsx");

const render = async (query: Record<string, string>) => {
  EndSession.mockClear();
  // Only searchParams is read; params is unused on this route.
  const props = { searchParams: Promise.resolve(query) } as Parameters<typeof SignInPage>[0];
  return renderToStaticMarkup(await SignInPage(props));
};

describe("the sign-in page", () => {
  it("shows the form without a notice", async () => {
    const html = await render({});
    expect(html).toContain("signIn.title");
    expect(html).toContain("signIn.submit");
    expect(html).not.toContain("notices.");
    expect(EndSession).not.toHaveBeenCalled();
  });

  it("refuses a user who is not an admin and ends their session", async () => {
    const html = await render({ notice: "refused" });
    expect(html).toContain("notices.refused");
    expect(html).toContain("signIn.submit");
    expect(EndSession).toHaveBeenCalled();
  });

  it("says the check was unavailable, keeping the session", async () => {
    const html = await render({ notice: "unavailable" });
    expect(html).toContain("notices.unavailable");
    expect(EndSession).not.toHaveBeenCalled();
  });

  it("ignores an unknown notice", async () => {
    expect(await render({ notice: "<script>" })).not.toContain("notices.");
  });
});
