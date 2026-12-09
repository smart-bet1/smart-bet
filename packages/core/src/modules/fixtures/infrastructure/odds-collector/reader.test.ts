import { describe, expect, it } from "vitest";
import { canonicalLine, captureSource, toCapture } from "./reader.ts";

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

describe("captureSource", () => {
  it("names Odds History pages by their host and other pages by the provider", () => {
    expect(captureSource("https://www.oddshistory.io/x", "primatips")).toBe("odds_history");
    expect(captureSource("https://oddshistory.io/x", "primatips")).toBe("odds_history");
    expect(captureSource("https://notoddshistory.io/x", "primatips")).toBe("primatips");
    expect(captureSource("https://primatips.com/tip/1", "primatips")).toBe("primatips");
  });
});

describe("canonicalLine", () => {
  it("stores no line as an empty string and keeps a line as the source wrote it", () => {
    expect(canonicalLine(null)).toBe("");
    expect(canonicalLine("")).toBe("");
    expect(canonicalLine("2.5")).toBe("2.5");
    expect(canonicalLine("-0.25")).toBe("-0.25");
    expect(() => canonicalLine("2,5")).toThrow();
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

  it.each([
    [{ ...row, kickoff_at: null }, odds, "no kickoff"],
    [{ ...row, quote_phase: "live" }, odds, "unsupported quote phase"],
    [{ ...row, source_url: "https://primatips.com/tip/1" }, odds, "unsupported quote phase"],
    [{ ...row, received_at: kickoff }, odds, "score received by kickoff"],
    [
      { ...row, fixture_id: crypto.randomUUID() },
      odds,
      "no provider capture with a kickoff for the fixture",
    ],
    [{ ...row, received_at: new Date("2025-01-04T14:00:00Z") }, odds, "score received by kickoff"],
    [row, [{ ...odds[0], price: 1.95 }], "invalid price"],
    [row, [{ ...odds[0], price: "1.0000" }], "invalid price"],
    [row, [{ ...odds[0], line: "zero" }], "invalid line"],
    [{ ...row, provider: "sgodds", source_url: "https://sgodds.com/1" }, odds, "unknown source"],
  ])("rejects %#", (input, prices, reason) => {
    expect(toCapture(input, prices, identities)).toMatchObject({ captureId: 5n, reason });
  });
});
