import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChartContainer, ChartStyle, ChartTooltipContent } from "./chart.tsx";

describe("ChartStyle", () => {
  it("sets a --color-<key> variable per coloured series, scoped to its chart", () => {
    const html = renderToStaticMarkup(
      <ChartStyle
        id="chart-«r1»"
        config={{ profit: { label: "Прибыль", color: "var(--primary)" }, bets: { label: "x" } }}
      />,
    );
    expect(html).toContain('[data-chart="chart-«r1»"]');
    expect(html).toContain("--color-profit: var(--primary);");
    expect(html).not.toContain("--color-bets");
  });

  it("renders nothing when no series has a colour", () => {
    expect(renderToStaticMarkup(<ChartStyle id="c" config={{ bets: { label: "x" } }} />)).toBe("");
  });
});

describe("ChartTooltipContent", () => {
  const tooltip = (props: Parameters<typeof ChartTooltipContent>[0]) =>
    renderToStaticMarkup(
      <ChartContainer config={{ y: { label: "Прибыль", color: "var(--primary)" } }}>
        <ChartTooltipContent {...props} />
      </ChartContainer>,
    );
  const payload = [{ dataKey: "y", name: "y", value: 1.2, payload: { text: "+1.20" } }];

  it("shows the heading and each value through the formatters, labelled from the config", () => {
    const html = tooltip({
      active: true,
      payload,
      label: 5,
      labelFormatter: (label) => `Ставка ${String(label)}`,
      formatter: (_, item) => (item.payload as { text: string }).text,
    });
    expect(html).toContain("Ставка 5");
    expect(html).toContain("Прибыль");
    expect(html).toContain("+1.20");
    expect(html).not.toContain("1.2<");
  });

  it("shows nothing while inactive", () => {
    expect(tooltip({ active: false, payload })).not.toContain("Прибыль");
  });
});
