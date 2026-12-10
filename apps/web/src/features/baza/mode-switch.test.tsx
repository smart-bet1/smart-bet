import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };
import { ModeSwitch } from "./mode-switch.tsx";
import type { BazaSearch } from "./view.ts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

const render = (search: BazaSearch, droppedFromLink: string[] = []) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="ru" messages={messages} timeZone="UTC">
      <ModeSwitch search={search} droppedFromLink={droppedFromLink} />
    </NextIntlClientProvider>,
  );

const { mode } = messages.Baza;

describe("the mode switch", () => {
  it("links to the other mode with the filters kept and says which values a switch drops", () => {
    const html = render({ championshipId: "c", home: "2,1", over2_5: "1.9", cursor: "x" });
    expect(html).toContain('href="/baza?championshipId=c&amp;mode=twins&amp;home=2%2C1"');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain(
      mode.willDrop.replace("{columns}", "ТБ 2.5").replace("{markets}", "П1, X, П2"),
    );
    expect(html).not.toContain(mode.markets);
  });

  it("in twins mode, picks the markets and names those still missing a value", () => {
    const html = render({ mode: "twins", home: "2.1" });
    expect(html).toContain('href="/baza?home=2.1"');
    expect(html).toContain(mode.markets);
    expect(html).toContain(mode.missing.replace("{columns}", "X, П2"));
  });

  it("names a complete twins search's markets, a URL's own set included", () => {
    const html = render({ mode: "twins", markets: "draw,over2_5", draw: "3", over2_5: "2" });
    expect(html).toContain(mode.twinsHint.replace("{markets}", "X, ТБ 2.5"));
    expect(html).toContain(mode.custom.replace("{markets}", "X, ТБ 2.5"));
  });

  it("names the typed values another markets choice drops, and those a pasted link lost", () => {
    const html = render({ mode: "twins", home: "2.1", draw: "3" }, ["over2_5"]);
    expect(html).toContain(mode.marketsWillDrop.replace("{columns}", "П1, X"));
    expect(html).toContain(
      mode.linkDropped.replace("{columns}", "ТБ 2.5").replace("{markets}", "П1, X, П2"),
    );
  });
});
