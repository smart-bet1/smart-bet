import { describe, expect, it } from "vitest";
import { gridOutcomes, oddsFilters, oddsFilterWindow } from "./match-grid.ts";

describe("oddsFilterWindow", () => {
  it.each([
    ["2", "1.999", "2.001"],
    ["2.1", "2.099", "2.101"],
    ["2.15", "2.149", "2.151"],
    ["2.10", "2.099", "2.101"],
    ["1.0005", "0.9995", "1.0015"],
    ["10", "9.999", "10.001"],
  ])("%s matches %s to %s, both included", (value, min, max) => {
    expect(oddsFilterWindow(value)).toEqual({ min, max });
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
      { column: "home", window: { min: "2.099", max: "2.101" } },
      { column: "over2_5", window: { min: "1.899", max: "1.901" } },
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
