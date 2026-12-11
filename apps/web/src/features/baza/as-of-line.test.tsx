import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };
import { AsOfLine } from "./as-of-line.tsx";

const AS_OF = "2026-12-10T10:00:00.000Z";

describe("AsOfLine", () => {
  it("shows the moment in the user's zone, without naming the zone", () => {
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="ru" messages={messages} timeZone="UTC">
        <AsOfLine asOf={AS_OF} timeZone="Europe/Moscow" />
      </NextIntlClientProvider>,
    );
    expect(html).toBe(
      `<p class="text-muted-foreground text-sm"><time dateTime="${AS_OF}">Данные на 10.12.2026, 13:00</time></p>`,
    );
  });
});
