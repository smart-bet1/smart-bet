import { describe, expect, it } from "vitest";
import type { GridColumn } from "./match-grid.ts";
import { truncateOdds, twinFilters, twinWindow } from "./twins.ts";

const ONE_X_TWO: GridColumn[] = ["home", "draw", "away"];

describe("truncateOdds", () => {
  it.each([
    ["2.1", "2.100"],
    ["2.1004", "2.100"],
    ["2.1005", "2.100"],
    ["2.1009", "2.100"],
    ["2.101", "2.101"],
    ["1.70", "1.700"],
    ["10", "10.000"],
    ["99999.9999", "99999.999"],
    ["1.0005", "1.000"],
    ["1.0009", "1.000"],
  ])("truncates %s to %s, dropping the fourth decimal", (value, truncated) => {
    expect(truncateOdds(value)).toBe(truncated);
  });

  it.each(["1", "2,1", "abc", "2.12345"])("throws on %j", (value) => {
    expect(() => truncateOdds(value)).toThrow(TypeError);
  });
});

describe("twinWindow", () => {
  it.each([
    ["2.1", "2.100", "2.101"],
    ["2.1005", "2.100", "2.101"],
    ["1.70", "1.700", "1.701"],
    ["2.999", "2.999", "3.000"],
    ["10", "10.000", "10.001"],
    ["1.0005", "1.000", "1.001"],
  ])("%s takes %s, included, to %s, excluded", (value, min, max) => {
    expect(twinWindow(value)).toEqual({ min, max, maxExcluded: true });
  });

  it.each(["", "1", "1.0", "2,1", "2.12345", "abc"])("refuses %j", (value) => {
    expect(twinWindow(value)).toBeNull();
  });
});

describe("twinFilters", () => {
  it("gives a window per chosen market, in column order", () => {
    expect(
      twinFilters({ away: "3.2", home: "2.1", draw: "3.4" }, ["away", "home", "draw"]),
    ).toEqual([
      { column: "home", window: { min: "2.100", max: "2.101", maxExcluded: true } },
      { column: "draw", window: { min: "3.400", max: "3.401", maxExcluded: true } },
      { column: "away", window: { min: "3.200", max: "3.201", maxExcluded: true } },
    ]);
  });

  it("takes a single market", () => {
    expect(twinFilters({ over2_5: "1.9" }, ["over2_5"])).toHaveLength(1);
  });

  it.each([
    ["a chosen market without a value", { home: "2.1", draw: "3.4" }, ONE_X_TWO],
    ["a value outside the chosen markets", { home: "2.1", over2_5: "1.9" }, ["home"]],
    ["an invalid value", { home: "1" }, ["home"]],
    ["no market", {}, []],
  ] as const)("throws on %s", (_, values, markets) => {
    expect(() => twinFilters(values, markets)).toThrow(TypeError);
  });
});
