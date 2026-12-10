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
    expect(oddsFilters({ over2_5: "1.9", home: "2.1" })).toEqual({
      ok: true,
      prices: [
        { column: "home", window: { min: "2.099", max: "2.101" } },
        { column: "over2_5", window: { min: "1.899", max: "1.901" } },
      ],
    });
  });

  it("filters nothing without values", () => {
    expect(oddsFilters({})).toEqual({ ok: true, prices: [] });
  });

  it("names every column whose value is not valid odds", () => {
    expect(oddsFilters({ home: "1", draw: "3.4", bttsNo: "x" })).toEqual({
      ok: false,
      invalid: ["home", "bttsNo"],
    });
  });
});

describe("gridOutcomes", () => {
  it("settles every column on a 2:1 home win", () => {
    expect(gridOutcomes({ homeGoals: 2, awayGoals: 1 })).toEqual({
      home: "win",
      draw: "lose",
      away: "lose",
      over2_5: "win",
      under2_5: "lose",
      bttsYes: "win",
      bttsNo: "lose",
      asianHome0: "win",
      asianAway0: "lose",
      over1_5: "win",
      under1_5: "lose",
      over3_5: "lose",
      under3_5: "win",
      homeOrDraw: "win",
      awayOrDraw: "lose",
    });
  });

  it("refunds both asian handicap 0 sides on a draw", () => {
    const outcomes = gridOutcomes({ homeGoals: 0, awayGoals: 0 });
    expect(outcomes).toMatchObject({
      draw: "win",
      asianHome0: "refund",
      asianAway0: "refund",
      bttsNo: "win",
      under1_5: "win",
      homeOrDraw: "win",
      awayOrDraw: "win",
    });
  });
});
