import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };
import { MatchTeams } from "./match-teams.tsx";

const HOME = { id: "e2e0b0a0-0000-4000-8000-000000000011", name: "Alpha FC" };
const AWAY = { id: "e2e0b0a0-0000-4000-8000-000000000012", name: "Borussia Mönchengladbach II" };

const render = () =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="ru" messages={messages} timeZone="UTC">
      <MatchTeams row={{ home: HOME, away: AWAY }} filterByTeam={() => {}} />
    </NextIntlClientProvider>,
  );

const titleOf = (name: string) => messages.Baza.filterByTeam.replace("{name}", name);

describe("MatchTeams", () => {
  it("shows home – away, each team a truncating button titled with its full name", () => {
    const html = render();
    expect(html.replace(/<[^>]+>/g, "")).toBe(`${HOME.name} – ${AWAY.name}`);
    const buttons = [...html.matchAll(/<button ([^>]*)>([^<]*)<\/button>/g)].map(
      ([, attributes = "", text]) => ({
        text,
        title: /title="([^"]*)"/.exec(attributes)?.[1],
        truncates: attributes.includes("truncate"),
      }),
    );
    expect(buttons).toEqual(
      [HOME.name, AWAY.name].map((name) => ({ text: name, title: titleOf(name), truncates: true })),
    );
  });
});
