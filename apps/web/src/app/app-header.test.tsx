import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSection } from "./app-header.tsx";

const isWebFlagOn = vi.hoisted(() => vi.fn());
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("../flags.ts", () => ({ isWebFlagOn }));
vi.mock("../features/access/sign-out-button.tsx", () => ({ SignOutButton: () => "sign-out" }));

const { AppHeader } = await import("./app-header.tsx");

const render = async (current: AppSection) => renderToStaticMarkup(await AppHeader({ current }));

/** Each link of the header's navigation as "href label", with "*" after the current one. */
const links = (html: string) =>
  [...html.matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map(([, attributes = "", label]) => {
    const href = attributes.match(/href="([^"]*)"/)?.[1];
    return `${href} ${label}${attributes.includes('aria-current="page"') ? " *" : ""}`;
  });

/** Every web flag is on apart from those named. */
const flagsOff = (...off: string[]) =>
  isWebFlagOn.mockImplementation(async (name: string) => !off.includes(name));

beforeEach(() => {
  isWebFlagOn.mockReset();
  flagsOff();
});

describe("the app header", () => {
  it("shows the brand, then the navigation, then signing out", async () => {
    const html = await render("baza");
    expect(html).toMatch(/^<header/);
    const order = ["brand", '<nav aria-label="navigation"', "sign-out"].map((part) =>
      html.indexOf(part),
    );
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("links to База, Мои фильтры and Аккаунт while matchGrid and savedFilters are on", async () => {
    expect(links(await render("baza"))).toEqual([
      "/baza links.baza *",
      "/saved-filters links.savedFilters",
      "/account links.account",
    ]);
    expect(isWebFlagOn).toHaveBeenCalledWith("matchGrid");
    expect(isWebFlagOn).toHaveBeenCalledWith("savedFilters");
  });

  it("hides the Мои фильтры link while savedFilters is off", async () => {
    flagsOff("savedFilters");
    expect(links(await render("account"))).toEqual([
      "/baza links.baza",
      "/account links.account *",
    ]);
  });

  it("hides the База and Мои фильтры links while matchGrid is off: both pages need it", async () => {
    flagsOff("matchGrid");
    expect(links(await render("account"))).toEqual(["/account links.account *"]);
  });

  it("marks only the current page", async () => {
    expect(links(await render("savedFilters"))).toEqual([
      "/baza links.baza",
      "/saved-filters links.savedFilters *",
      "/account links.account",
    ]);
  });
});
