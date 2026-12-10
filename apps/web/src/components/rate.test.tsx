import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import messages from "../../messages/ru.json" with { type: "json" };
import { CorridorSummary } from "./corridor-summary.tsx";
import { HistoryNote } from "./history-note.tsx";
import { Rate, type RateProps } from "./rate.tsx";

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

const UNITS: RateProps = {
  ...common,
  kind: "units",
  profitUnits: "12.4",
  sample: "matches",
  sampleSize: 30,
};

describe("Rate", () => {
  it("requires a sample size at the type level", () => {
    const { sampleSize: _omitted, ...withoutSample } = UNITS;
    // @ts-expect-error: a rate without its sample size must not compile.
    const element = <Rate {...withoutSample} />;
    expect(element).toBeDefined();
  });

  it("requires the value of a value-bearing kind, even if null", () => {
    const { profitUnits: _omitted, ...withoutValue } = UNITS;
    // @ts-expect-error: a not-computed value is an explicit null, never a missing prop.
    const element = <Rate {...withoutValue} />;
    expect(element).toBeDefined();
  });

  it("flags n = threshold − 1 with the catalogue hint", () => {
    const html = render(<Rate {...UNITS} sampleSize={29} />);
    expect(html).toContain('data-small-sample="true"');
    expect(html).toContain("+12.40");
    expect(html).toContain("29 матчей");
    expect(html).toContain('aria-label="Малая выборка"');
    expect(html).toContain("Малая выборка: 29 матчей при пороге 30. Значение ненадёжно.");
  });

  it("does not flag n = threshold and shows the profit in units, green", () => {
    const html = render(<Rate {...UNITS} />);
    expect(html).not.toContain("data-small-sample");
    expect(html).toContain("text-positive");
    expect(html).toContain("+12.40");
    expect(html).toContain("ед.");
    expect(html).toContain("30 матчей");
  });

  it("shows no value for n = 0 with a null value, and explains why", () => {
    const html = render(<Rate {...UNITS} profitUnits={null} sampleSize={0} />);
    expect(html).toContain('data-no-value="true"');
    expect(html).toContain("—");
    expect(html).not.toContain("ед.");
    expect(html).toContain("0 матчей");
    expect(html).toContain("Выборка пуста: значение не рассчитано.");
  });

  it("rejects a value over an empty sample instead of formatting it", () => {
    expect(() => render(<Rate {...UNITS} profitUnits="0" sampleSize={0} />)).toThrow(RangeError);
  });

  it("uses the small-sample hint for a matches count of 0", () => {
    const html = render(<Rate {...common} kind="matches" sampleSize={0} />);
    expect(html).toContain("0 матчей");
    expect(html).toContain("Малая выборка: 0 матчей при пороге 30. Значение ненадёжно.");
    expect(html).not.toContain("Выборка пуста");
  });

  it("shows ROI from a fraction as a signed percent, coloured by sign", () => {
    const html = render(
      <Rate {...common} kind="roi" roiFraction="0.0412" sample="bets" sampleSize={1234} />,
    );
    expect(html).toContain("+4.12");
    expect(html).toContain("%");
    expect(html).toContain("text-positive");
    expect(html).toMatch(/1\s234 ставки/);
  });

  it("groups thousands in the value like the sample size", () => {
    const html = render(
      <Rate {...common} kind="roi" roiFraction="12.3456" sample="bets" sampleSize={1234} />,
    );
    const group = /1(\s)234 ставки/.exec(html)?.[1];
    expect(group).toBeDefined();
    expect(html).toContain(`+1${group}234.56`);
  });

  it("shows hit rate as an unsigned percent in the neutral tone", () => {
    const html = render(
      <Rate {...common} kind="rate" rateFraction="0.45" sample="bets" sampleSize={100} />,
    );
    expect(html).toContain("45.00");
    expect(html).not.toContain("+45.00");
    expect(html).not.toMatch(/text-(?:positive|negative)/);
  });

  it("shows asOf as date and time in the given zone, with the zone's short name", () => {
    const html = render(<Rate {...UNITS} />);
    expect(html).toContain("на 07.12.2026, 15:30 GMT+3");
  });

  it("is neutral when the value rounds to zero", () => {
    const html = render(<Rate {...UNITS} profitUnits="0.004" sampleSize={100} />);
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
          { id: "home", title: "П1", flatProfit: "12.4", bets: 142 },
          { id: "over2_5", title: "ТБ 2.5", flatProfit: "-3", bets: 140 },
        ]}
      />,
    );
    const order = [
      "Матчи",
      "142 матча",
      "П1",
      "+12.40",
      "142 ставки",
      "ТБ 2.5",
      "-3.00",
      "140 ставок",
    ].map((text) => html.indexOf(text));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html.match(/data-slot="rate"/g)).toHaveLength(3);
  });

  it("flags every card of a small corridor", () => {
    const html = render(
      <CorridorSummary
        {...common}
        matchesCount={12}
        outcomes={[{ id: "draw", title: "X", flatProfit: "-1.5", bets: 12 }]}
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
