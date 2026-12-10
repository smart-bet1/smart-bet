import { describe, expect, it } from "vitest";
import type { GridColumn } from "./match-grid.ts";
import { countTwins, isTwin, isTwinPrice, truncateOdds, twinFilters, twinWindow } from "./twins.ts";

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
  ])("truncates %s to %s, dropping the fourth decimal", (value, truncated) => {
    expect(truncateOdds(value)).toBe(truncated);
  });
});

describe("isTwinPrice", () => {
  it.each([
    ["2.100", "2.1004"],
    ["2.100", "2.1005"],
    ["2.1005", "2.1000"],
    ["1.70", "1.7"],
    ["1.7", "1.7000"],
  ])("%s and %s are twins", (value, price) => {
    expect(isTwinPrice(value, price)).toBe(true);
  });

  it.each([
    ["2.100", "2.101"],
    ["2.100", "2.0999"],
    ["1.70", "1.71"],
    ["1.71", "1.70"],
  ])("%s and %s are not", (value, price) => {
    expect(isTwinPrice(value, price)).toBe(false);
  });
});

describe("twinWindow", () => {
  it.each([
    ["2.1", "2.100", "2.101"],
    ["2.1005", "2.100", "2.101"],
    ["1.70", "1.700", "1.701"],
    ["2.999", "2.999", "3.000"],
    ["10", "10.000", "10.001"],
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

describe("isTwin and countTwins", () => {
  const target = { home: "2.10", draw: "3.40", away: "3.20" };
  const match = (home: string | null, draw: string | null, away: string | null) => ({
    odds: { home, draw, away, over2_5: "1.9000" },
  });

  it("matches exactly on every chosen market", () => {
    expect(isTwin(target, match("2.1000", "3.4000", "3.2000").odds, ONE_X_TWO)).toBe(true);
  });

  it("drops the fourth decimal on both sides", () => {
    expect(isTwin(target, match("2.1004", "3.4005", "3.2009").odds, ONE_X_TWO)).toBe(true);
    expect(isTwin(target, match("2.1010", "3.4000", "3.2000").odds, ONE_X_TWO)).toBe(false);
  });

  it("is not a twin on a near miss of one market", () => {
    expect(isTwin({ ...target, home: "1.70" }, match("1.7100", "3.4", "3.2").odds, ONE_X_TWO)).toBe(
      false,
    );
  });

  it("is not a twin without a shown price on a chosen market", () => {
    expect(isTwin(target, match("2.1", null, "3.2").odds, ONE_X_TWO)).toBe(false);
  });

  it("has no twins for a market without a given value", () => {
    expect(isTwin({ home: "2.1" }, match("2.1", "3.4", "3.2").odds, ONE_X_TWO)).toBe(false);
    expect(isTwin(target, match("2.1", "3.4", "3.2").odds, [])).toBe(false);
  });

  it("matches a single market whatever the others show", () => {
    expect(isTwin({ home: "2.1" }, match("2.1003", "9.9", null).odds, ["home"])).toBe(true);
  });

  it("counts the twins among the candidates", () => {
    const candidates = [
      match("2.1000", "3.4000", "3.2000"),
      match("2.1005", "3.4004", "3.2001"),
      match("2.1010", "3.4000", "3.2000"),
      match("2.1000", null, "3.2000"),
      match("1.7000", "3.4000", "3.2000"),
    ];
    expect(countTwins(target, candidates, ONE_X_TWO)).toBe(2);
    expect(countTwins({ home: "2.1" }, candidates, ["home"])).toBe(3);
    expect(countTwins(target, [], ONE_X_TWO)).toBe(0);
  });
});
