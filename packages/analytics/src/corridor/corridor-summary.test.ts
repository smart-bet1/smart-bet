import { describe, expect, it } from "vitest";
import type { Selection } from "../settlement/settle.ts";
import { type CorridorMatch, summarizeCorridor } from "./corridor-summary.ts";

const OUTCOMES = {
  home: { market: "1x2", outcome: "home" },
  asianHome0: { market: "asian_handicap", line: "0", outcome: "home" },
  over2_5: { market: "totals", line: "2.5", outcome: "over" },
} satisfies Record<string, Selection>;
type Outcome = keyof typeof OUTCOMES;

const THRESHOLD = 3;
const AS_OF = new Date("2025-02-01T00:00:00.000Z");
const JAN_1 = new Date("2025-01-01T18:00:00.000Z");
const JAN_2 = new Date("2025-01-02T18:00:00.000Z");

// Given out of order: sorted, the matches are `awayWin` (Jan 1, id "a"), `homeWin` (Jan 1, id
// "b", the same kickoff) and `draw` (Jan 2).
const homeWin: CorridorMatch<Outcome> = {
  id: "b",
  kickoffAt: JAN_1,
  score: { homeGoals: 2, awayGoals: 1 },
  prices: { home: "2.10", asianHome0: "1.80", over2_5: "1.95" },
};
const draw: CorridorMatch<Outcome> = {
  id: "c",
  kickoffAt: JAN_2,
  score: { homeGoals: 1, awayGoals: 1 },
  // No over 2.5 price: no bet on it.
  prices: { home: "2.5000", asianHome0: "1.90" },
};
const awayWin: CorridorMatch<Outcome> = {
  id: "a",
  kickoffAt: JAN_1,
  score: { homeGoals: 0, awayGoals: 2 },
  prices: { home: "3", asianHome0: null, over2_5: "2.0" },
};

const summarize = (matches: CorridorMatch<Outcome>[]) =>
  summarizeCorridor({ asOf: AS_OF, outcomes: OUTCOMES, matches, smallSampleThreshold: THRESHOLD });

describe("summarizeCorridor", () => {
  const summary = summarize([draw, homeWin, awayWin]);

  it("echoes asOf and lists every match by kickoff, ties by ID", () => {
    expect(summary.asOf).toBe(AS_OF);
    expect(summary.matches).toEqual([
      { id: "a", kickoffAt: JAN_1 },
      { id: "b", kickoffAt: JAN_1 },
      { id: "c", kickoffAt: JAN_2 },
    ]);
  });

  it("adds odds − 1 for a win and −1 for a loss", () => {
    // Loss −1; win 2.10 − 1 = 1.10, total 0.10; draw, a loss: −0.90.
    expect(summary.outcomes.home).toEqual({
      bets: 3,
      wins: 1,
      losses: 2,
      voids: 0,
      profit: "-0.9",
      smallSample: false,
      runningProfit: { match: [0, 1, 2], profit: ["-1", "0.1", "-0.9"] },
    });
  });

  it("counts a void as a bet with no profit, and skips a null price", () => {
    // `awayWin` has no price; win 1.80 − 1 = 0.80; the draw voids asian handicap 0.
    expect(summary.outcomes.asianHome0).toEqual({
      bets: 2,
      wins: 1,
      losses: 0,
      voids: 1,
      profit: "0.8",
      smallSample: true,
      runningProfit: { match: [1, 2], profit: ["0.8", "0.8"] },
    });
  });

  it("skips a match without a price for the outcome", () => {
    // Two goals: a loss, −1; three: a win, 0.95, total −0.05; the draw has no price.
    expect(summary.outcomes.over2_5).toEqual({
      bets: 2,
      wins: 1,
      losses: 1,
      voids: 0,
      profit: "-0.05",
      smallSample: true,
      runningProfit: { match: [0, 1], profit: ["-1", "-0.05"] },
    });
  });

  it("sums exactly, with no floating-point error", () => {
    const wins = ["1.1", "1.2"].map((home, i) => ({
      ...homeWin,
      id: String(i),
      prices: { home },
    }));
    expect(summarize(wins).outcomes.home.profit).toBe("0.3");
  });

  it("gives zero bets and a small sample for an empty corridor", () => {
    expect(summarize([])).toEqual({
      asOf: AS_OF,
      matches: [],
      outcomes: Object.fromEntries(
        Object.keys(OUTCOMES).map((outcome) => [
          outcome,
          {
            bets: 0,
            wins: 0,
            losses: 0,
            voids: 0,
            profit: "0",
            smallSample: true,
            runningProfit: { match: [], profit: [] },
          },
        ]),
      ),
    });
  });

  it("rejects a threshold that is not a positive integer", () => {
    expect(() =>
      summarizeCorridor({ asOf: AS_OF, outcomes: OUTCOMES, matches: [], smallSampleThreshold: 0 }),
    ).toThrow(RangeError);
  });
});
