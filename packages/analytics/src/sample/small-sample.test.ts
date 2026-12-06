import { describe, expect, it } from "vitest";
import { isSmallSample } from "./small-sample.ts";

const THRESHOLD = 30;

describe("isSmallSample", () => {
  it.each([
    [0, true],
    [1, true],
    [THRESHOLD - 1, true],
    [THRESHOLD, false],
    [THRESHOLD + 1, false],
  ])("n = %i with threshold 30 is small: %s", (sampleSize, expected) => {
    expect(isSmallSample(sampleSize, THRESHOLD)).toBe(expected);
  });

  it("treats an empty sample as small even at the lowest threshold", () => {
    expect(isSmallSample(0, 1)).toBe(true);
    expect(isSmallSample(1, 1)).toBe(false);
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects sample size %s", (n) => {
    expect(() => isSmallSample(n, THRESHOLD)).toThrow(RangeError);
  });

  it.each([0, -5, 2.5, Number.NaN])("rejects threshold %s", (threshold) => {
    expect(() => isSmallSample(10, threshold)).toThrow(RangeError);
  });
});
