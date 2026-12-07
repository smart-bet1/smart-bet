import { describe, expect, it } from "vitest";
import { isOddsInPrefixRange, parseOddsPrefix } from "./odds-prefix.ts";

describe("parseOddsPrefix", () => {
  it.each([
    ["2", "2", "3"],
    ["2.", "2", "3"],
    ["2.1", "2.1", "2.2"],
    ["2.15", "2.15", "2.16"],
    ["2,1", "2.1", "2.2"],
    ["2,", "2", "3"],
    ["2.0", "2.0", "2.1"],
    ["2.19", "2.19", "2.20"],
    ["2.9", "2.9", "3.0"],
    ["9.99", "9.99", "10.00"],
    ["2.1500", "2.1500", "2.1501"],
    ["12", "12", "13"],
    ["9.9999", "9.9999", "10.0000"],
    ["99999.9999", "99999.9999", "100000.0000"],
    ["99999", "99999", "100000"],
    [" 2.1 ", "2.1", "2.2"],
  ])("reads %j as [%s, %s)", (input, gte, lt) => {
    expect(parseOddsPrefix(input)).toEqual({ kind: "range", gte, lt });
  });

  it.each(["", "   "])("treats %j as no filter", (input) => {
    expect(parseOddsPrefix(input)).toEqual({ kind: "empty" });
  });

  it.each([
    "abc",
    ".5",
    ",5",
    "2..1",
    "2.1.3",
    "2,1,3",
    "2.,1",
    "-2",
    "+2",
    "1e2",
    "2 .1",
    "02",
    "0",
    "0.",
    "0.5",
    "100000",
    "123456789012345678901",
    "2.12345",
    "NaN",
    "Infinity",
    "２",
  ])("rejects %j", (input) => {
    expect(parseOddsPrefix(input)).toEqual({ kind: "invalid" });
  });
});

describe("isOddsInPrefixRange", () => {
  const range = (input: string) => {
    const filter = parseOddsPrefix(input);
    if (filter.kind !== "range") throw new Error(`expected a range for ${input}`);
    return filter;
  };

  it.each([
    ["2.1", "2.10", true],
    ["2.1", "2.19", true],
    ["2.1", "2.195", true],
    ["2.1", "2.1999", true],
    ["2.1", "2.20", false],
    ["2.1", "2.09", false],
    ["2", "2.00", true],
    ["2", "2.99", true],
    ["2", "3.00", false],
    ["2", "1.99", false],
    ["2.15", "2.15", true],
    ["2.15", "2.1500", true],
    ["2.15", "2.159", true],
    ["2.15", "2.16", false],
    ["2.1500", "2.15", true],
    ["2.1500", "2.151", false],
    ["2", "20.00", false],
    ["2.150", "2.15", true],
    ["2.10", "2.1", true],
    ["2.10", "2.1000", true],
    ["2.1", "2.2000", false],
  ])("prefix %s %s odds %s", (input, odds, expected) => {
    expect(isOddsInPrefixRange(odds, range(input))).toBe(expected);
  });

  it.each(["", "2,10", "abc", "1e2", "-2.1"])("rejects malformed odds %j", (odds) => {
    expect(() => isOddsInPrefixRange(odds, range("2"))).toThrow(TypeError);
  });
});
