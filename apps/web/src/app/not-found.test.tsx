import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const isWebFlagOn = vi.hoisted(() => vi.fn());
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string, values?: { page: string }) =>
    values ? `${key}(${values.page})` : key,
}));
vi.mock("../flags.ts", () => ({ isWebFlagOn }));

const { default: NotFound } = await import("./not-found.tsx");

const render = async () => renderToStaticMarkup(await NotFound());

beforeEach(() => {
  isWebFlagOn.mockReset().mockResolvedValue(true);
});

describe("the 404 page", () => {
  it("titles itself and links to База while its flags are on", async () => {
    const html = await render();
    expect(html).toContain("<title>pageTitle(title)</title>");
    expect(html).toMatch(/<h1[^>]*>title<\/h1>/);
    expect(html).toMatch(/<a [^>]*href="\/baza"[^>]*>toBaza<\/a>/);
  });

  it.each(["matchGrid", "accounts"])("shows no link to База while %s is off", async (off) => {
    isWebFlagOn.mockImplementation(async (name: string) => name !== off);
    const html = await render();
    expect(html).toContain("<title>pageTitle(title)</title>");
    expect(html).not.toContain("/baza");
  });
});
