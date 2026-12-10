import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireWebFlag = vi.hoisted(() => vi.fn());
const requireActiveAccount = vi.hoisted(() => vi.fn());
const searchMatches = vi.hoisted(() => vi.fn());
const requestTimeZone = vi.hoisted(() => vi.fn());
const BazaScreen = vi.hoisted(() =>
  vi.fn(({ search }: { search: Record<string, string> }) => JSON.stringify(search)),
);
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@smart-bet/web-platform/server", () => ({ apiRequest: async () => ({}) }));
vi.mock("../../config.ts", () => ({
  webConfig: () => ({ apiUrl: "http://api.test", clientIp: { kind: "local" } }),
}));
vi.mock("../../flags.ts", () => ({ requireWebFlag }));
vi.mock("../../features/access/session.ts", () => ({ requireActiveAccount }));
vi.mock("../../features/baza/api.ts", () => ({ searchMatches }));
vi.mock("../../features/baza/baza-screen.tsx", () => ({ BazaScreen }));
vi.mock("../../i18n/request-time-zone.ts", () => ({ requestTimeZone }));
vi.mock("../../i18n/time-zone-cookie.tsx", () => ({ TimeZoneCookie: () => null }));

const { default: BazaPage } = await import("./page.tsx");

const render = async (query: Record<string, string>) => {
  const props = { searchParams: Promise.resolve(query) } as Parameters<typeof BazaPage>[0];
  return renderToStaticMarkup(await BazaPage(props));
};

const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";

beforeEach(() => {
  requireWebFlag.mockReset().mockResolvedValue(undefined);
  requireActiveAccount.mockReset().mockResolvedValue({ user: { email: "u@example.com" } });
  searchMatches.mockReset().mockResolvedValue({ ok: true, page: { rows: [] } });
  requestTimeZone.mockReset().mockResolvedValue("Europe/Moscow");
  BazaScreen.mockClear();
});

describe("the База page", () => {
  it("is not found while the matchGrid flag is off, and asks the API nothing", async () => {
    requireWebFlag.mockImplementation(async (name: string) => {
      if (name === "matchGrid") throw new Error(NOT_FOUND);
    });
    await expect(render({})).rejects.toThrow(NOT_FOUND);
    expect(requireActiveAccount).not.toHaveBeenCalled();
    expect(searchMatches).not.toHaveBeenCalled();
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

  it("reads the days and shows times in UTC while the browser's zone is unknown", async () => {
    requestTimeZone.mockResolvedValue("UTC");
    await render({ from: "2025-03-11" });
    expect(searchMatches).toHaveBeenCalledWith(
      { from: "2025-03-11" },
      expect.objectContaining({ timeZone: "UTC" }),
    );
    expect(BazaScreen).toHaveBeenCalledWith(
      expect.objectContaining({ timeZone: "UTC" }),
      undefined,
    );
  });
});
