import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Rate, type RateProps } from "./rate.tsx";

const THRESHOLD = 30;

const LABELS: RateProps["labels"] = {
  sample: "n-label",
  asOf: "as-of-label",
  smallSample: "small-label",
  smallSampleHint: "small-hint",
  noValue: "no-value",
};

function render(props: Partial<RateProps> & Pick<RateProps, "sampleSize">): string {
  return renderToStaticMarkup(
    <Rate
      value="+12.40"
      unit="u"
      tone="positive"
      smallSampleThreshold={THRESHOLD}
      labels={LABELS}
      {...props}
    />,
  );
}

describe("Rate", () => {
  it("requires a sample size at the type level", () => {
    // @ts-expect-error: a rate without its sample size must not compile.
    const element = <Rate value="+1.00" smallSampleThreshold={THRESHOLD} labels={LABELS} />;
    expect(element).toBeDefined();
  });

  it("requires a threshold at the type level", () => {
    // @ts-expect-error: the threshold comes from configuration and has no default.
    const element = <Rate value="+1.00" sampleSize={50} labels={LABELS} />;
    expect(element).toBeDefined();
  });

  it("flags n = threshold − 1: muted value, warning flag with its hint", () => {
    const html = render({ sampleSize: THRESHOLD - 1 });
    expect(html).toContain('data-small-sample="true"');
    expect(html).toContain("+12.40");
    expect(html).toContain("text-muted-foreground");
    expect(html).not.toContain("text-positive");
    expect(html).toContain('aria-label="small-label"');
    expect(html).toMatch(/aria-describedby="([^"]+)".*id="\1"[^>]*>small-hint</);
    expect(html).toContain("n-label");
    expect(html).toContain("as-of-label");
  });

  it("does not flag n = threshold: toned value, no flag", () => {
    const html = render({ sampleSize: THRESHOLD });
    expect(html).not.toContain("data-small-sample");
    expect(html).toContain("text-positive");
    expect(html).not.toContain("small-label");
    expect(html).not.toContain("small-hint");
    expect(html).toContain("+12.40");
    expect(html).toContain("n-label");
    expect(html).toContain("as-of-label");
  });

  it("shows no value for n = 0, flagged, with sample and asOf", () => {
    const html = render({ sampleSize: 0 });
    expect(html).toContain('data-small-sample="true"');
    expect(html).toContain('data-empty="true"');
    expect(html).not.toContain("+12.40");
    expect(html).toContain("no-value");
    expect(html).toContain("small-hint");
    expect(html).toContain("n-label");
    expect(html).toContain("as-of-label");
  });

  it("shows the sample label as the value of a count rate", () => {
    const html = renderToStaticMarkup(
      <Rate sampleSize={0} smallSampleThreshold={THRESHOLD} labels={LABELS} />,
    );
    expect(html.match(/n-label/g)).toHaveLength(1);
    expect(html).not.toContain("no-value");
    expect(html).toContain("small-hint");
  });

  it("shows the negative tone", () => {
    expect(render({ sampleSize: 100, value: "-3.00", tone: "negative" })).toContain(
      "text-negative",
    );
  });

  it.each([-1, 2.5])("rejects sample size %s", (sampleSize) => {
    expect(() => render({ sampleSize })).toThrow(RangeError);
  });
});
