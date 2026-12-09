import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdmin = vi.hoisted(() => vi.fn());
const getSession = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("../features/access/admin-gate.ts", () => ({ requireAdmin }));
vi.mock("../features/access/session.ts", () => ({ getSession }));

const { default: AdminHomePage } = await import("./page.tsx");

beforeEach(() => {
  requireAdmin.mockReset();
  getSession.mockReset();
});

describe("the admin home page", () => {
  it("renders nothing and asks for nothing else when the admin check redirects", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT /sign-in"));
    await expect(AdminHomePage()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(getSession).not.toHaveBeenCalled();
  });

  it("renders for an admin, with a way to sign out", async () => {
    requireAdmin.mockResolvedValue({ id: "u1", role: "admin" });
    getSession.mockResolvedValue({ user: { email: "ann@example.com" } });
    const html = renderToStaticMarkup(await AdminHomePage());
    expect(html).toContain('<nav aria-label="navigation"');
    for (const key of ["title", "signedInAs", "signOut", "usersLink", "auditLink", "feedbackLink"])
      expect(html).toContain(key);
    expect(html).toContain('href="/users"');
    expect(html).toContain('href="/audit"');
    expect(html).toContain('href="/feedback"');
  });
});
