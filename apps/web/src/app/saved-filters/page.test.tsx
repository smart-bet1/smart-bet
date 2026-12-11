import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireWebFlag = vi.hoisted(() => vi.fn());
const requireActiveAccount = vi.hoisted(() => vi.fn());
const listSavedFilters = vi.hoisted(() => vi.fn());
const SavedFiltersScreen = vi.hoisted(() => vi.fn(() => "screen"));
const AppHeader = vi.hoisted(() => vi.fn(() => "header"));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@smart-bet/web-platform/server", () => ({ apiRequest: async () => ({}) }));
vi.mock("../../config.ts", () => ({
  webConfig: () => ({ apiUrl: "http://api.test", clientIp: { kind: "local" } }),
}));
vi.mock("../../flags.ts", () => ({ requireWebFlag }));
vi.mock("../../features/access/session.ts", () => ({ requireActiveAccount }));
vi.mock("../../features/saved-filters/api.ts", () => ({ listSavedFilters }));
vi.mock("../../features/saved-filters/saved-filters-screen.tsx", () => ({ SavedFiltersScreen }));
vi.mock("../../lib/request-time-zone.ts", () => ({ requestTimeZone: async () => "Europe/Moscow" }));
vi.mock("../../lib/time-zone-cookie.tsx", () => ({ TimeZoneCookie: () => null }));
vi.mock("../app-header.tsx", () => ({ AppHeader }));

const { default: SavedFiltersPage } = await import("./page.tsx");

const render = async (query: Record<string, string>) => {
  const props = { searchParams: Promise.resolve(query) } as Parameters<typeof SavedFiltersPage>[0];
  return renderToStaticMarkup(await SavedFiltersPage(props));
};

const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";

beforeEach(() => {
  requireWebFlag.mockReset().mockResolvedValue(undefined);
  requireActiveAccount.mockReset().mockResolvedValue({ user: { email: "u@example.com" } });
  listSavedFilters
    .mockReset()
    .mockResolvedValue({ ok: true, page: { filters: [], nextCursor: null } });
  SavedFiltersScreen.mockClear();
});

describe("the Мои фильтры page", () => {
  it.each(["savedFilters", "matchGrid", "accounts"])(
    "is not found while the %s flag is off, and asks the API nothing",
    async (off) => {
      requireWebFlag.mockImplementation(async (name: string) => {
        if (name === off) throw new Error(NOT_FOUND);
      });
      await expect(render({})).rejects.toThrow(NOT_FOUND);
      expect(listSavedFilters).not.toHaveBeenCalled();
      expect(SavedFiltersScreen).not.toHaveBeenCalled();
    },
  );

  it("sends a visitor without an active account away before asking the API", async () => {
    requireActiveAccount.mockRejectedValue(new Error("NEXT_REDIRECT /sign-in"));
    await expect(render({})).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(listSavedFilters).not.toHaveBeenCalled();
  });

  it("shows the app header with Мои фильтры as the current page", async () => {
    const html = await render({});
    expect(html).toContain("header");
    expect(AppHeader).toHaveBeenCalledWith({ current: "savedFilters" }, undefined);
  });

  it("lists the page the URL's cursor names, in the user's zone", async () => {
    const html = await render({ cursor: "c", other: "x" });
    expect(listSavedFilters).toHaveBeenCalledWith("c", expect.anything());
    expect(SavedFiltersScreen).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: "c", timeZone: "Europe/Moscow" }),
      undefined,
    );
    expect(html).toContain("title");
  });
});
