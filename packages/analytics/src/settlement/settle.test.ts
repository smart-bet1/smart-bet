import { describe, expect, it } from "vitest";
import { type Selection, type Settlement, settle } from "./settle.ts";

const score = (homeGoals: number, awayGoals: number) => ({ homeGoals, awayGoals });

type Case = [string, Selection, [number, number], Settlement];

describe("settle", () => {
  it.each<Case>([
    ["home win: home", { market: "1x2", outcome: "home" }, [2, 1], "win"],
    ["home win: draw", { market: "1x2", outcome: "draw" }, [2, 1], "loss"],
    ["home win: away", { market: "1x2", outcome: "away" }, [2, 1], "loss"],
    ["draw: draw", { market: "1x2", outcome: "draw" }, [1, 1], "win"],
    ["draw: home", { market: "1x2", outcome: "home" }, [0, 0], "loss"],
    ["away win: away", { market: "1x2", outcome: "away" }, [0, 3], "win"],
  ])("1x2, %s", (_name, selection, [home, away], expected) => {
    expect(settle(selection, score(home, away))).toBe(expected);
  });

  it.each<Case>([
    ["3 goals over 2.5", { market: "totals", line: "2.5", outcome: "over" }, [2, 1], "win"],
    ["3 goals under 2.5", { market: "totals", line: "2.5", outcome: "under" }, [2, 1], "loss"],
    ["2 goals over 2.5", { market: "totals", line: "2.5", outcome: "over" }, [1, 1], "loss"],
    ["2 goals under 2.5", { market: "totals", line: "2.5", outcome: "under" }, [1, 1], "win"],
    ["0 goals under 1.5", { market: "totals", line: "1.5", outcome: "under" }, [0, 0], "win"],
    ["4 goals over 3.5", { market: "totals", line: "3.5", outcome: "over" }, [4, 0], "win"],
    ["2 goals over 2", { market: "totals", line: "2", outcome: "over" }, [1, 1], "void"],
    ["2 goals under 2.0", { market: "totals", line: "2.0", outcome: "under" }, [2, 0], "void"],
    ["3 goals over 2", { market: "totals", line: "2", outcome: "over" }, [2, 1], "win"],
    ["1 goal under 2", { market: "totals", line: "2", outcome: "under" }, [1, 0], "win"],
  ])("totals, %s", (_name, selection, [home, away], expected) => {
    expect(settle(selection, score(home, away))).toBe(expected);
  });

  it.each<Case>([
    ["both scored: yes", { market: "btts", outcome: "yes" }, [1, 1], "win"],
    ["both scored: no", { market: "btts", outcome: "no" }, [2, 1], "loss"],
    ["only home scored: yes", { market: "btts", outcome: "yes" }, [3, 0], "loss"],
    ["only away scored: no", { market: "btts", outcome: "no" }, [0, 1], "win"],
    ["no goals: no", { market: "btts", outcome: "no" }, [0, 0], "win"],
  ])("btts, %s", (_name, selection, [home, away], expected) => {
    expect(settle(selection, score(home, away))).toBe(expected);
  });

  it.each<Case>([
    ["home win: 1X", { market: "double_chance", outcome: "home_or_draw" }, [2, 0], "win"],
    ["home win: X2", { market: "double_chance", outcome: "away_or_draw" }, [2, 0], "loss"],
    ["draw: 1X", { market: "double_chance", outcome: "home_or_draw" }, [1, 1], "win"],
    ["draw: X2", { market: "double_chance", outcome: "away_or_draw" }, [1, 1], "win"],
    ["away win: 1X", { market: "double_chance", outcome: "home_or_draw" }, [0, 1], "loss"],
    ["away win: X2", { market: "double_chance", outcome: "away_or_draw" }, [0, 1], "win"],
  ])("double chance, %s", (_name, selection, [home, away], expected) => {
    expect(settle(selection, score(home, away))).toBe(expected);
  });

  it.each<Case>([
    ["home win: home", { market: "asian_handicap", line: "0", outcome: "home" }, [1, 0], "win"],
    ["home win: away", { market: "asian_handicap", line: "0", outcome: "away" }, [1, 0], "loss"],
    ["away win: away", { market: "asian_handicap", line: "0", outcome: "away" }, [1, 2], "win"],
    ["away win: home", { market: "asian_handicap", line: "0", outcome: "home" }, [1, 2], "loss"],
    ["draw: home", { market: "asian_handicap", line: "0", outcome: "home" }, [2, 2], "void"],
    ["draw: away", { market: "asian_handicap", line: "0", outcome: "away" }, [0, 0], "void"],
  ])("asian handicap 0, %s", (_name, selection, [home, away], expected) => {
    expect(settle(selection, score(home, away))).toBe(expected);
  });

  it.each(["2.25", "2.75", "-1", "", "2.5x"])("refuses totals line %j", (line) => {
    expect(() => settle({ market: "totals", line, outcome: "over" }, score(1, 1))).toThrow(
      RangeError,
    );
  });

  it.each(["0.0", "-0", "0.00"])("reads asian handicap line %j as 0", (line) => {
    expect(settle({ market: "asian_handicap", line, outcome: "home" }, score(1, 1))).toBe("void");
    expect(settle({ market: "asian_handicap", line, outcome: "away" }, score(0, 1))).toBe("win");
  });

  it.each(["-1", "0.5", "-0.25", "", "0x0", "+0"])("refuses asian handicap line %j", (line) => {
    expect(() => settle({ market: "asian_handicap", line, outcome: "home" }, score(1, 0))).toThrow(
      RangeError,
    );
  });

  it.each([
    [-1, 0],
    [1.5, 0],
    [0, Number.NaN],
  ])("refuses the score %d:%d", (home, away) => {
    expect(() => settle({ market: "1x2", outcome: "home" }, score(home, away))).toThrow(RangeError);
  });
});
