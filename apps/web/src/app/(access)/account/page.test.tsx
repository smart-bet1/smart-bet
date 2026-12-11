import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireActiveAccount = vi.hoisted(() => vi.fn());
const AppHeader = vi.hoisted(() =>
  vi.fn(({ current }: { current: string }) => `header:${current}`),
);
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("../../../features/access/session.ts", () => ({ requireActiveAccount }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("../../app-header.tsx", () => ({ AppHeader }));

const { default: AccountPage } = await import("./page.tsx");

beforeEach(() => {
  requireActiveAccount.mockReset().mockResolvedValue({ user: { email: "u@example.com" } });
  AppHeader.mockClear();
});

describe("the account page", () => {
  it("shows the app header with Аккаунт as the current page, above the account's actions", async () => {
    const html = renderToStaticMarkup(await AccountPage());
    expect(html).toMatch(/^header:account/);
    expect(html.indexOf("header:account")).toBeLessThan(html.indexOf("account.title"));
    expect(html).toContain("account.signOutEverywhere");
  });

  it("leaves the sign-out button to the header and keeps signing out on all devices", async () => {
    const html = renderToStaticMarkup(await AccountPage());
    expect(html).toContain(">account.signOutEverywhere<");
    expect(html).not.toContain(">account.signOut<");
  });
});
