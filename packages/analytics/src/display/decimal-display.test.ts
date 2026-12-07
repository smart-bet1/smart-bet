import { describe, expect, it } from "vitest";
import {
  displayOdds,
  displayProfit,
  displayRate,
  signedProfit,
  signedRoi,
} from "./decimal-display.ts";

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

describe("signedProfit", () => {
  it.each([
    ["2.4", { text: "+2.40", sign: "positive" }],
    ["-1", { text: "-1.00", sign: "negative" }],
    ["-0.004", { text: "0.00", sign: "zero" }],
  ])("shows %s as %o", (input, expected) => {
    expect(signedProfit(input)).toEqual(expected);
  });
});

describe("signedRoi", () => {
  it.each([
    ["0.0412", { text: "+4.12", sign: "positive" }],
    ["-0.031", { text: "-3.10", sign: "negative" }],
    ["0.00005", { text: "+0.01", sign: "positive" }],
    ["-0.00005", { text: "-0.01", sign: "negative" }],
    ["0.00004", { text: "0.00", sign: "zero" }],
    ["-0.00004", { text: "0.00", sign: "zero" }],
    ["0", { text: "0.00", sign: "zero" }],
    ["1.5", { text: "+150.00", sign: "positive" }],
  ])("shows the fraction %s as %o", (input, expected) => {
    expect(signedRoi(input)).toEqual(expected);
  });

  it.each(["", "4.12%", "1e-2", "+0.1"])("rejects malformed input %j", (input) => {
    expect(() => signedRoi(input)).toThrow(TypeError);
  });
});

describe("displayRate", () => {
  it.each([
    ["0.45", "45.00"],
    ["0.00005", "0.01"],
    ["0.12345", "12.35"],
    ["0.00004", "0.00"],
    ["0", "0.00"],
    ["1", "100.00"],
  ])("shows the fraction %s as %s", (input, expected) => {
    expect(displayRate(input)).toBe(expected);
  });

  it.each(["-0.01", "1.0001"])("rejects %s outside [0, 1]", (input) => {
    expect(() => displayRate(input)).toThrow(RangeError);
  });

  it.each(["", "45%", ".5"])("rejects malformed input %j", (input) => {
    expect(() => displayRate(input)).toThrow(TypeError);
  });
});
