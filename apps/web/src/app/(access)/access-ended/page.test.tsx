import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getEntitlements = vi.hoisted(() => vi.fn());
const redirect = vi.hoisted(() =>
  vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
);
vi.mock("next/navigation", () => ({ redirect, useRouter: () => ({}) }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("../../../features/access/session.ts", () => ({ getEntitlements }));

const { default: AccessEndedPage } = await import("./page.tsx");

beforeEach(() => {
  redirect.mockClear();
});

describe("the ended-access page", () => {
  it("sends a signed-out visitor to sign-in", async () => {
    getEntitlements.mockResolvedValue(null);
    await expect(AccessEndedPage()).rejects.toThrow("NEXT_REDIRECT /sign-in");
  });

  it("sends a user whose access is active to their account", async () => {
    getEntitlements.mockResolvedValue({ features: { data: true } });
    await expect(AccessEndedPage()).rejects.toThrow("NEXT_REDIRECT /account");
  });

  it("tells a user whose access ended, and offers both ways to sign out", async () => {
    getEntitlements.mockResolvedValue({ features: { data: false } });
    const html = renderToStaticMarkup(await AccessEndedPage());
    expect(redirect).not.toHaveBeenCalled();
    for (const key of [
      "accessEnded.title",
      "accessEnded.text",
      ">account.signOut<",
      ">account.signOutEverywhere<",
    ])
      expect(html).toContain(key);
  });
});
