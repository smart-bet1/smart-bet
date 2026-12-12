import { matchGridQuerySchema } from "@smart-bet/contracts";
import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { gridOutcomes, oddsFilters, oddsFilterWindow } from "./match-grid.ts";

describe("oddsFilterWindow", () => {
  it.each([
    ["3", "3", "4"],
    ["3.0", "3", "4"],
    ["3.00", "3", "4"],
    ["3.1", "3.1", "3.2"],
    ["3.10", "3.1", "3.2"],
    ["3.15", "3.15", "3.16"],
    ["3.150", "3.15", "3.16"],
    ["3.157", "3.157", "3.158"],
    ["3.1570", "3.157", "3.158"],
    ["1.0005", "1.0005", "1.0006"],
    ["1.9", "1.9", "2"],
    ["2.999", "2.999", "3"],
    ["10", "10", "11"],
    ["10.155", "10.155", "10.156"],
    ["99999.9999", "99999.9999", "100000"],
  ])("%s matches %s, included, to %s, excluded", (value, min, max) => {
    expect(oddsFilterWindow(value)).toEqual({ min, max });
  });

  /** Whether a four-decimal price is in the window, compared as decimals, as SQL compares. */
  const matches = (value: string, price: string): boolean => {
    const window = oddsFilterWindow(value);
    if (!window) throw new Error(`not an odds filter value: ${value}`);
    const at = new Decimal(price);
    return at.gte(window.min) && at.lt(window.max);
  };

  it.each([
    ["3", "2.9999", false],
    ["3", "3.0000", true],
    ["3", "3.9999", true],
    ["3", "4.0000", false],
    ["3.1", "3.0999", false],
    ["3.1", "3.1000", true],
    ["3.10", "3.1999", true],
    ["3.1", "3.2000", false],
    ["3.15", "3.1499", false],
    ["3.15", "3.1500", true],
    ["3.15", "3.1599", true],
    ["3.15", "3.1600", false],
    ["3.157", "3.1569", false],
    ["3.157", "3.1570", true],
    ["3.157", "3.1579", true],
    ["3.157", "3.1580", false],
    ["10", "9.9999", false],
    ["10", "10.9999", true],
    ["10", "11.0000", false],
  ])("%s takes the price %s: %s", (value, price, taken) => {
    expect(matches(value, price)).toBe(taken);
  });

  it("takes a comma value once the query schema has read the comma as the decimal point", () => {
    const value = matchGridQuerySchema.parse({ home: "2,15" }).home;
    expect(value).toBe("2.15");
    expect(oddsFilterWindow(value ?? "")).toEqual({ min: "2.15", max: "2.16" });
  });

  it.each([
    "",
    "2.",
    ".5",
    "-1",
    "2.12345",
    "123456",
    "2,1",
    "1e2",
    " 2.1",
    "Infinity",
    "1",
    "1.0",
    "0.5",
    "0",
  ])("refuses %j", (value) => {
    expect(oddsFilterWindow(value)).toBeNull();
  });
});

describe("oddsFilters", () => {
  it("gives a window per filtered column, in column order", () => {
    expect(oddsFilters({ over2_5: "1.9", home: "2.1" })).toEqual([
      { column: "home", window: { min: "2.1", max: "2.2" } },
      { column: "over2_5", window: { min: "1.9", max: "2" } },
    ]);
  });

  it("filters nothing without values", () => {
    expect(oddsFilters({})).toEqual([]);
  });

  it("throws on a value the query schema would have refused", () => {
    expect(() => oddsFilters({ home: "1" })).toThrow(TypeError);
  });
});

describe("gridOutcomes", () => {
  it("settles every column on a 2:1 home win", () => {
    expect(gridOutcomes({ homeGoals: 2, awayGoals: 1 })).toEqual({
      home: "win",
      draw: "loss",
      away: "loss",
      over2_5: "win",
      under2_5: "loss",
      bttsYes: "win",
      bttsNo: "loss",
      asianHome0: "win",
      asianAway0: "loss",
      over1_5: "win",
      under1_5: "loss",
      over3_5: "loss",
      under3_5: "win",
      homeOrDraw: "win",
      awayOrDraw: "loss",
    });
  });

  it("voids both asian handicap 0 sides on a draw", () => {
    const outcomes = gridOutcomes({ homeGoals: 0, awayGoals: 0 });
    expect(outcomes).toMatchObject({
      draw: "win",
      asianHome0: "void",
      asianAway0: "void",
      bttsNo: "win",
      under1_5: "win",
      homeOrDraw: "win",
      awayOrDraw: "win",
    });
  });
});
