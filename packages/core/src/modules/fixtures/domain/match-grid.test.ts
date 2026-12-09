import { describe, expect, it } from "vitest";
import { oddsPrefixRange } from "./match-grid.ts";

describe("oddsPrefixRange", () => {
  it.each([
    ["2.1", "2.1", "2.2"],
    ["2.15", "2.15", "2.16"],
    ["2.", "2", "3"],
    ["2", "2", "3"],
    ["1.9", "1.9", "2.0"],
    ["9.99", "9.99", "10.00"],
    ["1.0", "1.0", "1.1"],
    ["1.0001", "1.0001", "1.0002"],
  ])("%s selects from %s up to %s, excluded", (prefix, from, to) => {
    expect(oddsPrefixRange(prefix)).toEqual({ from, to });
  });

  it.each(["", ".5", "-1", "2.12345", "123456", "2,1", "1e2", " 2.1"])("refuses %j", (prefix) => {
    expect(oddsPrefixRange(prefix)).toBeNull();
  });
});
