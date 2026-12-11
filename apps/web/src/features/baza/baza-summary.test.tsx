import { type MatchSummary, matchGridColumns } from "@smart-bet/contracts";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };
import type { SummaryResult } from "./api.ts";
import { AsOfLine } from "./as-of-line.tsx";
import { BazaSummary } from "./baza-summary.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

const FIXTURE = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";
const noBets = {
  bets: 0,
  wins: 0,
  losses: 0,
  voids: 0,
  profit: "0",
  smallSample: true,
  equityCurve: { match: [], profit: [] },
};

function summaryWith(outcomes: Partial<MatchSummary["outcomes"]>): MatchSummary {
  return {
    asOf: AS_OF,
    smallSampleThreshold: 5,
    matchCount: 1,
    matches: [{ id: FIXTURE, kickoffAt: "2025-03-01T15:00:00.000Z" }],
    outcomes: {
      ...Object.fromEntries(matchGridColumns.map((column) => [column, noBets])),
      ...outcomes,
    } as MatchSummary["outcomes"],
  };
}

const AS_OF = "2026-12-10T10:00:00.000Z";

const render = (result: SummaryResult, search = {}, pageAsOf = AS_OF) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="ru" messages={messages} timeZone="UTC">
      <BazaSummary result={result} search={search} pageAsOf={pageAsOf} timeZone="Europe/Moscow" />
    </NextIntlClientProvider>,
  );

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

describe("BazaSummary", () => {
  it("shows its own message when the summary failed", () => {
    const html = render({ ok: false, error: "unavailable" });
    expect(html).toContain(messages.Baza.summary.errors.unavailable);
    expect(html).not.toContain('data-slot="rate-card"');
  });

  it("shows that the chosen outcome has no bets instead of a chart", () => {
    const html = render({ ok: true, summary: summaryWith({}) }, { chart: "draw" });
    expect(html).toContain(messages.Baza.summary.noBets);
    expect(html).not.toContain('data-slot="chart"');
    expect(html).toContain(messages.HistoryNote.label);
  });

  it("shows an error instead of a curve that names a match the summary lacks", () => {
    const summary = summaryWith({
      draw: {
        ...noBets,
        bets: 1,
        losses: 1,
        profit: "-1",
        equityCurve: { match: [3], profit: ["-1"] },
      },
    });
    const html = render({ ok: true, summary }, { chart: "draw" });
    expect(html).toContain(messages.Baza.summary.errors.unexpected);
    expect(html).not.toContain('data-slot="chart"');
  });

  it("draws the chosen outcome's curve under its title", () => {
    const summary = summaryWith({
      draw: {
        ...noBets,
        bets: 1,
        losses: 1,
        profit: "-1",
        equityCurve: { match: [0], profit: ["-1"] },
      },
    });
    const html = render({ ok: true, summary }, { chart: "draw" });
    expect(html).toContain(messages.Baza.summary.chartTitle.replace("{outcome}", "X"));
    expect(html).toContain('data-slot="chart"');
    expect(html).not.toContain(messages.Baza.summary.noBets);
    // The data moment is the page's one "Данные на" line; cards and the chart do not repeat it.
    expect(html).not.toContain("10.12.2026");
    expect(html).not.toContain("GMT");
  });

  it("shows its own data moment when it was read as of another than the page's", () => {
    const html = render({ ok: true, summary: summaryWith({}) }, {}, "2026-12-10T09:00:00.000Z");
    expect(html).toContain("Данные на 10.12.2026, 13:00");
  });
});
