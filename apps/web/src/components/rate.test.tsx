import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import messages from "../../messages/ru.json" with { type: "json" };
import { CorridorSummary } from "./corridor-summary.tsx";
import { HistoryNote } from "./history-note.tsx";
import { Rate } from "./rate.tsx";

const THRESHOLD = 30;
const common = {
  smallSampleThreshold: THRESHOLD,
  asOf: "2026-12-07T12:30:00Z",
  timeZone: "Europe/Moscow",
};

function render(node: ReactNode): string {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="ru" messages={messages}>
      {node}
    </NextIntlClientProvider>,
  );
}

describe("Rate", () => {
  it("requires a sample size at the type level", () => {
    // @ts-expect-error: a rate without its sample size must not compile.
    const element = <Rate {...common} unit="units" value="1" sample="matches" />;
    expect(element).toBeDefined();
  });

  it("does not take a separate value for a matches count", () => {
    // @ts-expect-error: the count is the sample size.
    const element = <Rate {...common} unit="matches" value="5" sampleSize={5} />;
    expect(element).toBeDefined();
  });

  it("flags n = threshold − 1 with the catalogue hint", () => {
    const html = render(
      <Rate {...common} unit="units" value="12.4" sample="matches" sampleSize={29} />,
    );
    expect(html).toContain('data-small-sample="true"');
    expect(html).toContain("+12.40");
    expect(html).toContain("29 матчей");
    expect(html).toContain('aria-label="Малая выборка"');
    expect(html).toContain("Малая выборка: 29 матчей при пороге 30. Значение ненадёжно.");
  });

  it("does not flag n = threshold and shows the profit in units, green", () => {
    const html = render(
      <Rate {...common} unit="units" value="12.4" sample="matches" sampleSize={30} />,
    );
    expect(html).not.toContain("data-small-sample");
    expect(html).toContain("text-positive");
    expect(html).toContain("+12.40");
    expect(html).toContain("ед.");
    expect(html).toContain("30 матчей");
  });

  it("shows no value for n = 0 and explains why", () => {
    const html = render(
      <Rate {...common} unit="units" value="0" sample="matches" sampleSize={0} />,
    );
    expect(html).toContain('data-empty="true"');
    expect(html).not.toContain("0.00");
    expect(html).toContain("—");
    expect(html).toContain("0 матчей");
    expect(html).toContain("Выборка пуста: значение не рассчитано.");
  });

  it("shows asOf as date and time in the given zone, naming the zone", () => {
    const html = render(
      <Rate {...common} unit="percent" value="-2.5" sample="bets" sampleSize={1234} />,
    );
    expect(html).toContain("на 07.12.2026, 15:30 (Europe/Moscow)");
    expect(html).toContain("-2.50");
    expect(html).toContain("text-negative");
    expect(html).toMatch(/1\s234 ставки/);
  });

  it("is neutral when the value rounds to zero", () => {
    const html = render(
      <Rate {...common} unit="units" value="0.004" sample="matches" sampleSize={100} />,
    );
    expect(html).toContain("0.00");
    expect(html).not.toMatch(/text-(?:positive|negative)/);
  });
});

describe("CorridorSummary", () => {
  it("shows the matches count first, then flat profit per outcome", () => {
    const html = render(
      <CorridorSummary
        {...common}
        matchesCount={142}
        outcomes={[
          { outcome: "home", flatProfit: "12.4", sampleSize: 142 },
          { outcome: "over", line: "2.5", flatProfit: "-3", sampleSize: 142 },
        ]}
      />,
    );
    const order = ["Матчи", "142 матча", "П1", "+12.40", "ТБ 2.5", "-3.00"].map((text) =>
      html.indexOf(text),
    );
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html.match(/data-slot="rate"/g)).toHaveLength(3);
  });

  it("flags every card of a small corridor", () => {
    const html = render(
      <CorridorSummary
        {...common}
        matchesCount={12}
        outcomes={[{ outcome: "draw", flatProfit: "-1.5", sampleSize: 12 }]}
      />,
    );
    expect(html.match(/data-small-sample="true"/g)).toHaveLength(2);
  });
});

describe("HistoryNote", () => {
  it("renders the catalogue label", () => {
    expect(render(<HistoryNote />)).toContain("История, не прогноз");
  });
});
