import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdmin = vi.hoisted(() => vi.fn());
const getSession = vi.hoisted(() => vi.fn());
const isFlagOn = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("../features/access/admin-gate.ts", () => ({ requireAdmin }));
vi.mock("../features/access/session.ts", () => ({ getSession }));
vi.mock("../flags.ts", () => ({ isFlagOn }));

const { default: AdminHomePage } = await import("./page.tsx");

beforeEach(() => {
  requireAdmin.mockReset();
  getSession.mockReset();
  isFlagOn.mockReset();
});

const LINKS = ['href="/users"', 'href="/audit"', 'href="/feedback"', 'href="/data-health"'];

describe("the admin home page", () => {
  it("renders nothing and asks for nothing else when the admin check redirects", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT /sign-in"));
    await expect(AdminHomePage()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(getSession).not.toHaveBeenCalled();
    expect(isFlagOn).not.toHaveBeenCalled();
  });

  it("renders for an admin, with a way to sign out", async () => {
    requireAdmin.mockResolvedValue({ id: "u1", role: "admin" });
    getSession.mockResolvedValue({ user: { email: "ann@example.com" } });
    isFlagOn.mockResolvedValue(true);
    const html = renderToStaticMarkup(await AdminHomePage());
    expect(html).toContain('<nav aria-label="navigation"');
    for (const key of [
      "title",
      "signedInAs",
      "signOut",
      "usersLink",
      "auditLink",
      "feedbackLink",
      "dataHealthLink",
    ])
      expect(html).toContain(key);
    for (const link of LINKS) expect(html).toContain(link);
    expect(isFlagOn).toHaveBeenCalledWith("accounts");
  });

  it("hides the links to pages behind the accounts flag while it is off", async () => {
    requireAdmin.mockResolvedValue({ id: "u1", role: "admin" });
    getSession.mockResolvedValue({ user: { email: "ann@example.com" } });
    isFlagOn.mockResolvedValue(false);
    const html = renderToStaticMarkup(await AdminHomePage());
    expect(html).toContain("signOut");
    for (const link of LINKS) expect(html).not.toContain(link);
  });
});
