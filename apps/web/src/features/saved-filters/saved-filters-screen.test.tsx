import type { SavedFilter } from "@smart-bet/contracts";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };
import type { ListResult } from "./api.ts";
import { SavedFiltersScreen } from "./saved-filters-screen.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./actions.ts", () => ({ renameFilter: vi.fn(), deleteFilter: vi.fn() }));

const ID = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";
const filter = (filters: SavedFilter["state"]["filters"], name = "Хозяева 2.1"): SavedFilter => ({
  id: ID,
  name,
  mode: "corridor",
  state: { version: 1, filters },
  // 22:30 UTC on 9 December: already the 10th in Moscow.
  createdAt: "2026-12-09T22:30:00.000Z",
  updatedAt: "2026-12-09T22:30:00.000Z",
});

const render = (result: ListResult, cursor?: string) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="ru" messages={messages} timeZone="UTC">
      <SavedFiltersScreen result={result} cursor={cursor} timeZone="Europe/Moscow" />
    </NextIntlClientProvider>,
  );

const text = (html: string) => html.replace(/<[^>]+>/g, "|");

describe("SavedFiltersScreen", () => {
  it("describes each filter's conditions, its kickoff days and creation in the user's zone", () => {
    const html = render({
      ok: true,
      page: {
        filters: [
          filter({
            home: "2,1",
            over2_5: "1.9",
            championshipId: "e2e0b0a0-0000-4000-8000-000000000001",
            teamId: "e2e0b0a0-0000-4000-8000-000000000011",
            side: "home",
            from: "2025-02-28T21:00:00.000Z",
            to: "2025-03-10T21:00:00.000Z",
          }),
        ],
        nextCursor: null,
      },
    });
    const shown = text(html);
    for (const part of [
      "Хозяева 2.1",
      "Создан 10.12.2026",
      "П1 2.1",
      "ТБ 2.5 1.9",
      "Один чемпионат",
      "Одна команда, дома",
      "Начало: 01.03.2025 – 10.03.2025",
    ])
      expect(shown).toContain(`|${part}|`);
    expect(html).toContain(
      'href="/baza?championshipId=e2e0b0a0-0000-4000-8000-000000000001&amp;teamId=e2e0b0a0-0000-4000-8000-000000000011&amp;side=home&amp;from=2025-03-01&amp;to=2025-03-10&amp;home=2%2C1&amp;over2_5=1.9"',
    );
    expect(html).not.toContain(messages.SavedFilters.pages.label);
  });

  it("shows a bound off a day's start as its moment, and a filter of every match as such", () => {
    const html = render({
      ok: true,
      page: {
        filters: [filter({ from: "2025-03-01T00:00:00.000Z" }), filter({}, "Все")],
        nextCursor: "next",
      },
    });
    expect(text(html)).toContain("|Начало: с 01.03.2025, 03:00|");
    expect(text(html)).toContain(`|${messages.SavedFilters.conditions.all}|`);
    expect(html).toContain('href="/saved-filters?cursor=next"');
  });

  it("names a saved period and opens База on it, to be resolved on the day it opens", () => {
    const html = render({
      ok: true,
      page: { filters: [filter({ period: "30d", home: "2,1" })], nextCursor: null },
    });
    expect(text(html)).toContain("|Начало: последние 30 дней|");
    expect(html).toContain('href="/baza?period=30d&amp;home=2%2C1"');
  });

  it("points to База when there are no filters yet", () => {
    const html = render({ ok: true, page: { filters: [], nextCursor: null } });
    expect(html).toContain(messages.SavedFilters.empty);
    expect(html).toContain('href="/baza"');
  });

  it("shows the list's error, and the first page for a bad link", () => {
    expect(render({ ok: false, error: "forbidden" })).toContain(
      messages.SavedFilters.errors.forbidden,
    );
    const html = render({ ok: false, error: "link" }, "bad");
    expect(html).toContain(messages.SavedFilters.errors.link);
    expect(html).toContain('href="/saved-filters"');
  });
});
