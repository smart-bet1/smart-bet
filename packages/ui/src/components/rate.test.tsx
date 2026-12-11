import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Rate, type RateProps } from "./rate.tsx";

const LABELS: RateProps["labels"] = {
  sample: "n-label",
  noValue: "no-value",
};

const VALID: RateProps = {
  value: "+12.40",
  unit: "u",
  tone: "positive",
  sampleSize: 30,
  labels: LABELS,
};

function render(props: Partial<RateProps>): string {
  return renderToStaticMarkup(<Rate {...VALID} {...props} />);
}

describe("Rate", () => {
  it("requires a sample size at the type level", () => {
    const { sampleSize: _omitted, ...withoutSample } = VALID;
    // @ts-expect-error: a rate without its sample size must not compile.
    const element = <Rate {...withoutSample} />;
    expect(element).toBeDefined();
  });

  it("shows the value toned by sign, with its sample", () => {
    const html = render({});
    expect(html).toContain("+12.40");
    expect(html).toContain("text-positive");
    expect(html).toContain("n-label");
  });

  it("tones a value over a sample of one like any other", () => {
    const html = render({ sampleSize: 1 });
    expect(html).toContain("text-positive");
    expect(html).toContain("n-label");
  });

  it("shows no value for n = 0 with a null value, with its sample", () => {
    const html = render({ sampleSize: 0, value: null });
    expect(html).toContain('data-no-value="true"');
    expect(html).toContain("no-value");
    expect(html).not.toContain(">u<");
    expect(html).toContain("n-label");
  });

  it("rejects a value over an empty sample", () => {
    expect(() => render({ sampleSize: 0, value: "0.00" })).toThrow(RangeError);
  });

  it("shows the placeholder, neutral, for a value not computed over a large sample", () => {
    const html = render({ sampleSize: 100, value: null });
    expect(html).toContain("no-value");
    expect(html).not.toContain("text-positive");
  });

  it("shows the sample label as the value of a count rate", () => {
    const { value: _value, unit: _unit, tone: _tone, ...count } = VALID;
    const html = renderToStaticMarkup(<Rate {...count} sampleSize={0} />);
    expect(html.match(/n-label/g)).toHaveLength(1);
    expect(html).not.toContain("no-value");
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
