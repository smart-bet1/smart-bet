import { describe, expect, it } from "vitest";
import { captureSource, toCapture } from "./reader.ts";

const fixtureId = "6f1c2d4e-1111-4222-8333-944455556666";
const kickoff = new Date("2025-01-04T15:00:00Z");
const identities = new Map([
  [
    fixtureId,
    {
      nameSource: "primatips",
      championship: "premier-league-england",
      homeTeam: "Newcastle Utd",
      awayTeam: "Arsenal",
      kickoffAt: kickoff,
    },
  ],
]);

const row = {
  id: 5n,
  fixture_id: fixtureId,
  provider: "primatips",
  external_id: "958787",
  source_url: "https://www.oddshistory.io/match/1",
  competition: "Premier League",
  bookmaker: "pinnacle",
  quote_phase: "closing" as string | null,
  kickoff_at: kickoff as Date | null,
  home_team: "Newcastle United",
  away_team: "Arsenal",
  home_goals: 2 as number | null,
  away_goals: 1 as number | null,
  received_at: new Date("2026-12-01T10:00:00Z"),
};
const odds = [
  { capture_id: 5n, market: "asian_handicap", line: "0", selection: "home", price: "1.9500" },
];

const primatips = {
  ...row,
  source_url: "https://primatips.com/tip/newcastle-arsenal-958787",
  bookmaker: null,
  quote_phase: null,
};
const price = (market: string, line: string, selection: string, value = "1.9000") => ({
  capture_id: 5n,
  market,
  line,
  selection,
  price: value,
});

describe("captureSource", () => {
  it("takes the source and its phase from the page's host", () => {
    expect(captureSource("https://www.oddshistory.io/x")).toEqual({
      source: "odds_history",
      phase: "closing",
    });
    expect(captureSource("https://oddshistory.io/x")?.source).toBe("odds_history");
    expect(captureSource("https://primatips.com/tip/1")).toEqual({
      source: "primatips",
      phase: null,
    });
    expect(captureSource("https://notoddshistory.io/x")).toBeNull();
    expect(captureSource("https://sgodds.com/1")).toBeNull();
  });
});

describe("toCapture", () => {
  it("keeps the source, bookmaker and record, with the provider's names", () => {
    expect(toCapture(row, odds, identities)).toMatchObject({
      sourceRecord: "odds_collector:capture:5",
      source: "odds_history",
      bookmaker: "pinnacle",
      fixture: { homeTeam: "Newcastle Utd", nameSource: "primatips" },
      prices: [{ market: "asian_handicap", line: "0", outcome: "home", price: "1.9500" }],
      result: { homeGoals: 2, awayGoals: 1 },
    });
  });

  it("takes every market the collector stores, lines in their stored form", () => {
    const all = [
      price("1x2", "", "home"),
      price("1x2", "", "draw"),
      price("1x2", "", "away"),
      price("btts", "", "yes"),
      price("double_chance", "", "home_or_draw"),
      price("double_chance", "", "away_or_draw"),
      price("totals", "2.50", "over"),
      price("asian_handicap", "-0.25", "away"),
    ];
    const capture = toCapture(primatips, all, identities);
    expect("prices" in capture && capture.prices.map((p) => p.line)).toEqual([
      "",
      "",
      "",
      "",
      "",
      "",
      "2.5",
      "-0.25",
    ]);
  });

  it.each([
    [{ ...row, kickoff_at: null }, odds, "no kickoff", true],
    [
      { ...row, fixture_id: crypto.randomUUID() },
      odds,
      "no provider capture with a kickoff for the fixture",
      true,
    ],
    [{ ...row, source_url: "https://sgodds.com/1" }, odds, "unknown source", false],
    [{ ...row, quote_phase: "live" }, odds, "unsupported quote phase", false],
    [{ ...row, quote_phase: null }, odds, "unsupported quote phase", false],
    [{ ...primatips, quote_phase: "closing" }, odds, "unsupported quote phase", false],
    [
      { ...row, kickoff_at: new Date(kickoff.getTime() + 37 * 3_600_000) },
      odds,
      "kickoff differs from the provider's",
      false,
    ],
    [{ ...row, received_at: kickoff }, odds, "score received by kickoff", false],
    [row, [{ ...odds[0], price: 1.95 }], "invalid price", false],
    [row, [{ ...odds[0], price: "1.0000" }], "invalid price", false],
    [row, [{ ...odds[0], line: "zero" }], "invalid line", false],
    [row, [price("corners", "9.5", "over")], "unknown market", false],
    [row, [price("1x2", "", "home_or_away")], "unknown outcome", false],
    [row, [price("totals", "", "over")], "line missing", false],
    [row, [price("btts", "0.5", "yes")], "unexpected line", false],
  ])("rejects %#: %s", (input, prices, reason, retryable) => {
    expect(toCapture(input, prices, identities)).toMatchObject({
      captureId: 5n,
      reason,
      retryable,
    });
  });

  it("allows an Odds History kickoff within 36 hours of the provider's", () => {
    const near = { ...row, kickoff_at: new Date(kickoff.getTime() + 35 * 3_600_000) };
    expect(toCapture(near, odds, identities)).not.toHaveProperty("reason");
  });
});
