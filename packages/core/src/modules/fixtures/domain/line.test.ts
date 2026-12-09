import { describe, expect, it } from "vitest";
import { canonicalLine } from "./line.ts";

describe("canonicalLine", () => {
  it.each([
    [null, ""],
    ["", ""],
    ["2.50", "2.5"],
    ["2.5", "2.5"],
    ["-0", "0"],
    ["0.00", "0"],
    ["-0.25", "-0.25"],
    ["+1.5", "1.5"],
    [" 3 ", "3"],
    ["0.0000001", "0.0000001"],
  ])("%j is %j", (raw, line) => {
    expect(canonicalLine(raw)).toBe(line);
  });

  it.each(["abc", "Infinity", "NaN", "0x10", "1e1", "1.", ".5", "1 2"])("refuses %j", (raw) => {
    expect(() => canonicalLine(raw)).toThrow();
  });
});
