import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Rate, type RateProps } from "./rate.tsx";
import { openOnClick } from "./small-sample-flag.tsx";

const THRESHOLD = 30;

const LABELS: RateProps["labels"] = {
  sample: "n-label",
  asOf: "as-of-label",
  smallSample: "small-label",
  smallSampleHint: "small-hint",
  noValue: "no-value",
};

const VALID: RateProps = {
  value: "+12.40",
  unit: "u",
  tone: "positive",
  sampleSize: THRESHOLD,
  smallSampleThreshold: THRESHOLD,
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

  it("requires a threshold at the type level", () => {
    const { smallSampleThreshold: _omitted, ...withoutThreshold } = VALID;
    // @ts-expect-error: the threshold comes from configuration and has no default.
    const element = <Rate {...withoutThreshold} />;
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

  it("shows no value for n = 0 with a null value, flagged, with sample and asOf", () => {
    const html = render({ sampleSize: 0, value: null });
    expect(html).toContain('data-small-sample="true"');
    expect(html).toContain('data-no-value="true"');
    expect(html).toContain("no-value");
    expect(html).not.toContain(">u<");
    expect(html).toContain("small-hint");
    expect(html).toContain("n-label");
    expect(html).toContain("as-of-label");
  });

  it("rejects a value over an empty sample", () => {
    expect(() => render({ sampleSize: 0, value: "0.00" })).toThrow(RangeError);
  });

  it("shows the placeholder, neutral, for a value not computed over a large sample", () => {
    const html = render({ sampleSize: 100, value: null });
    expect(html).toContain("no-value");
    expect(html).not.toContain("data-small-sample");
    expect(html).not.toContain("text-positive");
  });

  it("shows the sample label as the value of a count rate", () => {
    const { value: _value, unit: _unit, tone: _tone, ...count } = VALID;
    const html = renderToStaticMarkup(<Rate {...count} sampleSize={0} />);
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

describe("SmallSampleFlag click", () => {
  it.each([false, true])("opens the hint (was open: %s) and keeps Radix from closing it", (was) => {
    const preventDefault = vi.fn();
    let open = was;
    const setOpen = (next: boolean | ((previous: boolean) => boolean)) => {
      open = typeof next === "function" ? next(open) : next;
    };
    openOnClick({ preventDefault }, setOpen);
    expect(open).toBe(true);
    expect(preventDefault).toHaveBeenCalledOnce();
  });
});
