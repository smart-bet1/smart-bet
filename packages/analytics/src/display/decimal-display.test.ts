import { describe, expect, it } from "vitest";
import { displayOdds, displayPercent, displayProfit } from "./decimal-display.ts";

describe("displayOdds", () => {
  it.each([
    ["2.1", "2.10"],
    ["2", "2.00"],
    ["1.85", "1.85"],
    ["1.8500", "1.85"],
    ["1.8510", "1.851"],
    ["3.125", "3.125"],
    ["1.2345", "1.2345"],
    ["1.23450", "1.2345"],
    ["1.0000", "1.00"],
    ["99999.9999", "99999.9999"],
    ["1001.5", "1001.50"],
  ])("shows %s as %s", (input, expected) => {
    expect(displayOdds(input)).toBe(expected);
  });

  it("does not round odds with more than four decimals", () => {
    expect(() => displayOdds("1.23456")).toThrow(RangeError);
  });

  it.each(["0", "0.00", "-1.50"])("rejects non-positive odds %s", (input) => {
    expect(() => displayOdds(input)).toThrow(RangeError);
  });

  it.each(["", " 1.85", "1,85", "1.", ".5", "+1.85", "1e2", "NaN", "Infinity", "abc"])(
    "rejects malformed input %j",
    (input) => {
      expect(() => displayOdds(input)).toThrow(TypeError);
    },
  );
});

describe("displayProfit", () => {
  it.each([
    ["2.4", "+2.40"],
    ["-1", "-1.00"],
    ["0", "0.00"],
    ["-0", "0.00"],
    ["0.0000", "0.00"],
    ["12.3456", "+12.35"],
    ["0.005", "+0.01"],
    ["-0.005", "-0.01"],
    ["0.004", "0.00"],
    ["-0.004", "0.00"],
    ["123456789.125", "+123456789.13"],
  ])("shows %s as %s", (input, expected) => {
    expect(displayProfit(input)).toBe(expected);
  });

  it.each(["", "1,5", "+2.40", "2e3", "NaN", "-Infinity", " 1"])(
    "rejects malformed input %j",
    (input) => {
      expect(() => displayProfit(input)).toThrow(TypeError);
    },
  );
});

describe("displayPercent", () => {
  it.each([
    ["12.345", "+12.35"],
    ["-3.1", "-3.10"],
    ["0.12", "+0.12"],
    ["0", "0.00"],
    ["-0.004", "0.00"],
    ["100", "+100.00"],
  ])("shows %s as %s", (input, expected) => {
    expect(displayPercent(input)).toBe(expected);
  });

  it.each(["", "12%", "1e2", "+5"])("rejects malformed input %j", (input) => {
    expect(() => displayPercent(input)).toThrow(TypeError);
  });
});
