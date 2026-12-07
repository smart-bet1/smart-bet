import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
const checkAdmin = vi.hoisted(() => vi.fn());
vi.mock("../../features/access/admin-gate.ts", () => ({ checkAdmin }));
const EndSession = vi.hoisted(() => vi.fn(() => null));
vi.mock("../../features/access/end-session.tsx", () => ({ EndSession }));

const { default: SignInPage } = await import("./page.tsx");

const page = async (query: Record<string, string>) => {
  // Only searchParams is read; params is unused on this route.
  const props = { searchParams: Promise.resolve(query) } as Parameters<typeof SignInPage>[0];
  return SignInPage(props);
};

/** Every EndSession element in the tree, with its key. */
const endSessions = (node: ReactNode): ReactElement[] => {
  if (Array.isArray(node)) return node.flatMap(endSessions);
  if (!isValidElement(node)) return [];
  const own = node.type === EndSession ? [node] : [];
  return [...own, ...endSessions((node.props as { children?: ReactNode }).children)];
};

beforeEach(() => {
  checkAdmin.mockReset();
  EndSession.mockClear();
});

describe("the sign-in page", () => {
  it("shows the form without a notice, and asks the API nothing", async () => {
    const html = renderToStaticMarkup(await page({}));
    expect(html).toContain("signIn.title");
    expect(html).toContain("signIn.submit");
    expect(html).not.toContain("notices.");
    expect(checkAdmin).not.toHaveBeenCalled();
  });

  it("refuses a user the API refuses and ends their session, anew on each render", async () => {
    checkAdmin.mockResolvedValue({ kind: "refused" });
    const first = await page({ notice: "refused" });
    expect(renderToStaticMarkup(first)).toContain("notices.refused");
    expect(EndSession).toHaveBeenCalledOnce();
    const [a] = endSessions(first);
    const [b] = endSessions(await page({ notice: "refused" }));
    expect(a?.key).toBeTruthy();
    expect(a?.key).not.toBe(b?.key);
  });

  it.each([
    [{ kind: "admin", me: { id: "u1", role: "admin" } }],
    [{ kind: "signedOut" }],
    [{ kind: "unavailable" }],
  ])("ignores a refusal in the URL when the API answers %j", async (check) => {
    checkAdmin.mockResolvedValue(check);
    const html = renderToStaticMarkup(await page({ notice: "refused" }));
    expect(html).not.toContain("notices.refused");
    expect(EndSession).not.toHaveBeenCalled();
  });

  it("says the check was unavailable, keeping the session", async () => {
    const html = renderToStaticMarkup(await page({ notice: "unavailable" }));
    expect(html).toContain("notices.unavailable");
    expect(EndSession).not.toHaveBeenCalled();
    expect(checkAdmin).not.toHaveBeenCalled();
  });

  it("ignores an unknown notice", async () => {
    expect(renderToStaticMarkup(await page({ notice: "<script>" }))).not.toContain("notices.");
  });
});
