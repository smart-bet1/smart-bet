import { describe, expect, it } from "vitest";
import { compareDecimal } from "./compare-decimal.ts";

describe("compareDecimal", () => {
  it.each([
    ["2.1875", "2.50", -1],
    ["2.50", "2.1875", 1],
    ["2.5", "2.50", 0],
    ["10.00", "9.99", 1],
    ["575.79", "6.50", 1],
    ["1.0104", "1.01", 1],
    ["-1.5", "0", -1],
    ["-2.5", "-10", 1],
  ])("%s vs %s → %i", (a, b, expected) => {
    expect(compareDecimal(a, b)).toBe(expected);
  });

  it("sorts odds by value, not by text", () => {
    expect(["2.50", "10.00", "2.1875", "2.5", "1.05"].sort(compareDecimal)).toEqual([
      "1.05",
      "2.1875",
      "2.50",
      "2.5",
      "10.00",
    ]);
  });

  it.each(["", "2,5", "1e2", "NaN", " 2"])("rejects %j", (value) => {
    expect(() => compareDecimal(value, "1")).toThrow(TypeError);
  });
});
