import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireActiveAccount = vi.hoisted(() => vi.fn());
const AppHeader = vi.hoisted(() => vi.fn(() => "header"));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("../../../features/access/session.ts", () => ({ requireActiveAccount }));
vi.mock("../../../features/access/account-actions.tsx", () => ({
  AccountActions: () => "actions",
}));
vi.mock("../../app-header.tsx", () => ({ AppHeader }));

const { default: AccountPage } = await import("./page.tsx");

beforeEach(() => {
  requireActiveAccount.mockReset().mockResolvedValue({ user: { email: "u@example.com" } });
  AppHeader.mockClear();
});

describe("the account page", () => {
  it("sends a visitor without an active account away and renders no header", async () => {
    requireActiveAccount.mockRejectedValue(new Error("NEXT_REDIRECT /sign-in"));
    await expect(AccountPage()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(AppHeader).not.toHaveBeenCalled();
  });

  it("shows the app header with Аккаунт as the current page, above the account's actions", async () => {
    const html = renderToStaticMarkup(await AccountPage());
    expect(AppHeader).toHaveBeenCalledWith({ current: "account" }, undefined);
    expect(html.indexOf("header")).toBeLessThan(html.indexOf("account.title"));
    expect(html).toContain("actions");
  });
});
