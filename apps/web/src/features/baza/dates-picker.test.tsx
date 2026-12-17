import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import messages from "../../../messages/ru.json";
import { DatesPicker } from "./dates-picker.tsx";
import type { PeriodDays } from "./period.ts";
import type { BazaSearch } from "./view.ts";

const from = "2026-12-07T21:30:12.345Z";
const to = "2026-12-08T22:05:06.000Z";

function render(search: BazaSearch, period: PeriodDays | null = null, error?: string) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="ru" timeZone="Europe/Moscow" messages={messages}>
      <DatesPicker
        search={search}
        period={period}
        timeZone="Europe/Moscow"
        error={error}
        change={() => {}}
      />
    </NextIntlClientProvider>,
  );
}

describe("the kickoff dates control", () => {
  it.each([
    [{ from, to }, "с 08.12.2026, 00:30:12,345 до 09.12.2026, 01:05:06 (не включая)"],
    [{ from }, "с 08.12.2026, 00:30:12,345"],
    [{ to }, "до 09.12.2026, 01:05:06 (не включая)"],
    [{ from: "2026-12-07", to }, "с 07.12.2026 до 09.12.2026, 01:05:06 (не включая)"],
    [{ from, to: "2026-12-09" }, "08.12.2026, 00:30:12,345 – 09.12.2026"],
  ])("shows and offers to clear the exact bound(s) in %j", (search, label) => {
    const html = render(search);
    expect(html).toContain(`aria-label="Даты матчей: ${label}"`);
    expect(html).toContain(`>${label}</span>`);
    expect(html).toContain('aria-label="Сбросить даты"');
  });

  it("keeps the names and clear behavior of no dates, calendar days and rolling periods", () => {
    const all = render({});
    expect(all).toContain('aria-label="Даты матчей: Все даты"');
    expect(all).not.toContain("Сбросить даты");
    const days = { from: "2026-12-07", to: "2026-12-13" };
    const range = render(days);
    expect(range).toContain('aria-label="Даты матчей: 07.12.2026 – 13.12.2026"');
    expect(range).toContain('aria-label="Сбросить даты"');
    const rolling = render({ period: "7d" }, days);
    expect(rolling).toContain('aria-label="Даты матчей: Последние 7 дней"');
    expect(rolling).toContain('aria-label="Сбросить даты"');
  });

  it("shows malformed URL input as typed along with the refusal", () => {
    const bad = "2026-02-30T22:05:06.000Z";
    const html = render({ to: bad }, null, "Неверный диапазон");
    expect(html).toContain(`aria-label="Даты матчей: по ${bad}"`);
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain(">Неверный диапазон</span>");
  });
});
