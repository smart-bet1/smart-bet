import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireWebFlag = vi.hoisted(() => vi.fn());
const isWebFlagOn = vi.hoisted(() => vi.fn());
const requireActiveAccount = vi.hoisted(() => vi.fn());
const searchMatches = vi.hoisted(() => vi.fn());
const summarizeMatches = vi.hoisted(() => vi.fn());
const BazaSummary = vi.hoisted(() => vi.fn(() => "summary"));
const requestTimeZone = vi.hoisted(() => vi.fn());
const SaveFilter = vi.hoisted(() => vi.fn(() => "save"));
const ModeSwitch = vi.hoisted(() => vi.fn(() => "mode"));
const BazaScreen = vi.hoisted(() =>
  vi.fn(({ search }: { search: Record<string, string> }) => JSON.stringify(search)),
);
const AppHeader = vi.hoisted(() => vi.fn(() => "header"));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@smart-bet/web-platform/server", () => ({ apiRequest: async () => ({}) }));
vi.mock("../../config.ts", () => ({
  webConfig: () => ({ apiUrl: "http://api.test", clientIp: { kind: "local" } }),
}));
vi.mock("../../flags.ts", () => ({ requireWebFlag, isWebFlagOn }));
vi.mock("../../features/access/session.ts", () => ({ requireActiveAccount }));
vi.mock("../../features/baza/api.ts", () => ({ searchMatches, summarizeMatches }));
vi.mock("../../features/baza/baza-summary.tsx", () => ({ BazaSummary }));
vi.mock("../../features/baza/baza-screen.tsx", () => ({ BazaScreen }));
vi.mock("../../features/baza/save-filter.tsx", () => ({ SaveFilter }));
vi.mock("../../features/baza/mode-switch.tsx", () => ({ ModeSwitch }));
vi.mock("../../lib/request-time-zone.ts", () => ({ requestTimeZone }));
vi.mock("../../lib/time-zone-cookie.tsx", () => ({ TimeZoneCookie: () => null }));
vi.mock("../app-header.tsx", () => ({ AppHeader }));

const { default: BazaPage } = await import("./page.tsx");

const render = async (query: Record<string, string>) => {
  const props = { searchParams: Promise.resolve(query) } as Parameters<typeof BazaPage>[0];
  return renderToStaticMarkup(await BazaPage(props));
};

const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";

beforeEach(() => {
  requireWebFlag.mockReset().mockResolvedValue(undefined);
  isWebFlagOn.mockReset().mockResolvedValue(true);
  requireActiveAccount.mockReset().mockResolvedValue({ user: { email: "u@example.com" } });
  searchMatches.mockReset().mockResolvedValue({ ok: true, page: { rows: [] } });
  summarizeMatches.mockReset().mockResolvedValue({ ok: false, error: "unavailable" });
  requestTimeZone.mockReset().mockResolvedValue("Europe/Moscow");
  BazaScreen.mockClear();
  BazaSummary.mockClear();
  SaveFilter.mockClear();
  ModeSwitch.mockClear();
});

describe("the База page", () => {
  it("is not found while the matchGrid flag is off, and asks the API nothing", async () => {
    requireWebFlag.mockImplementation(async (name: string) => {
      if (name === "matchGrid") throw new Error(NOT_FOUND);
    });
    await expect(render({})).rejects.toThrow(NOT_FOUND);
    expect(requireActiveAccount).not.toHaveBeenCalled();
    expect(searchMatches).not.toHaveBeenCalled();
    expect(summarizeMatches).not.toHaveBeenCalled();
  });

  it("is not found while the accounts flag is off", async () => {
    requireWebFlag.mockImplementation(async (name: string) => {
      if (name === "accounts") throw new Error(NOT_FOUND);
    });
    await expect(render({})).rejects.toThrow(NOT_FOUND);
    expect(searchMatches).not.toHaveBeenCalled();
  });

  it("sends a visitor without an active account away before asking the API", async () => {
    requireActiveAccount.mockRejectedValue(new Error("NEXT_REDIRECT /sign-in"));
    await expect(render({})).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(searchMatches).not.toHaveBeenCalled();
  });

  it("shows the app header with База as the current page", async () => {
    const html = await render({});
    expect(html).toContain("header");
    expect(AppHeader).toHaveBeenCalledWith({ current: "baza" }, undefined);
  });

  it("asks the API with the URL's search and shows it", async () => {
    const html = await render({ home: "2,1", unknown: "x" });
    expect(searchMatches).toHaveBeenCalledWith(
      { home: "2,1" },
      expect.objectContaining({ timeZone: "Europe/Moscow" }),
    );
    expect(html).toContain("title");
    expect(BazaScreen).toHaveBeenCalledWith(
      expect.objectContaining({ timeZone: "Europe/Moscow" }),
      undefined,
    );
  });

  it("asks for the summary as of the page's moment and still shows the grid when it fails", async () => {
    const asOf = "2026-12-10T10:00:00.000Z";
    searchMatches.mockResolvedValue({ ok: true, page: { asOf, rows: [] } });
    const html = await render({ home: "2,1", chart: "draw" });
    expect(summarizeMatches).toHaveBeenCalledWith(
      { home: "2,1", chart: "draw", asOf },
      expect.objectContaining({ timeZone: "Europe/Moscow" }),
    );
    expect(BazaSummary).toHaveBeenCalledWith(
      expect.objectContaining({
        result: { ok: false, error: "unavailable" },
        timeZone: "Europe/Moscow",
      }),
      undefined,
    );
    expect(html).toContain("summary");
    expect(BazaScreen).toHaveBeenCalled();
  });

  it("asks for no summary when the page failed, and shows only the grid's message", async () => {
    searchMatches.mockResolvedValue({ ok: false, error: "unavailable" });
    await render({ home: "2,1" });
    expect(summarizeMatches).not.toHaveBeenCalled();
    expect(BazaSummary).not.toHaveBeenCalled();
    expect(SaveFilter).not.toHaveBeenCalled();
    expect(BazaScreen).toHaveBeenCalled();
  });

  it("offers to save the search's filters, without its page", async () => {
    await render({ home: "2,1", cursor: "c", chart: "draw" });
    expect(SaveFilter).toHaveBeenCalledWith(
      { search: { home: "2,1", chart: "draw" }, twins: false },
      undefined,
    );
    expect(isWebFlagOn).toHaveBeenCalledWith("savedFilters");
  });

  it("offers no saving while the savedFilters flag is off", async () => {
    isWebFlagOn.mockResolvedValue(false);
    await render({ home: "2,1" });
    expect(SaveFilter).not.toHaveBeenCalled();
    expect(BazaScreen).toHaveBeenCalled();
  });

  it("shows the mode switch and asks for the twins summary of a complete twins search", async () => {
    const asOf = "2026-12-10T10:00:00.000Z";
    searchMatches.mockResolvedValue({ ok: true, page: { asOf, rows: [] } });
    const twins = { mode: "twins", markets: "home", home: "2.1" };
    await render(twins);
    expect(ModeSwitch).toHaveBeenCalledWith({ search: twins, droppedFromLink: [] }, undefined);
    expect(summarizeMatches).toHaveBeenCalledWith({ ...twins, asOf }, expect.anything());
    expect(SaveFilter).toHaveBeenCalledWith({ search: twins, twins: true }, undefined);
  });

  it("tells the mode switch which odds a twins link carried outside its markets", async () => {
    await render({ mode: "twins", markets: "home", home: "2.1", draw: "3" });
    expect(ModeSwitch).toHaveBeenCalledWith(
      { search: { mode: "twins", markets: "home", home: "2.1" }, droppedFromLink: ["draw"] },
      undefined,
    );
  });

  it("asks for no summary while a twins search misses a market's value", async () => {
    await render({ mode: "twins", home: "2.1" });
    expect(searchMatches).toHaveBeenCalledWith({ mode: "twins", home: "2.1" }, expect.anything());
    expect(summarizeMatches).not.toHaveBeenCalled();
    expect(BazaSummary).not.toHaveBeenCalled();
    expect(BazaScreen).toHaveBeenCalled();
  });
});
