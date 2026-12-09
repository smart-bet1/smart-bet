import { describe, expect, it } from "vitest";
import { captureSource, toCapture } from "./reader.ts";

const fixtureId = "6f1c2d4e-1111-4222-8333-944455556666";
const kickoff = new Date("2025-01-04T15:00:00Z");
const identity = {
  nameSource: "primatips",
  championship: "premier-league-england",
  homeTeam: "Newcastle Utd",
  awayTeam: "Arsenal",
  kickoffAt: kickoff,
};
const identities = new Map([[fixtureId, identity]]);

/** An Odds History capture of the fixture. */
const row = {
  id: 5n,
  fixture_id: fixtureId,
  provider: "primatips",
  external_id: "958787",
  source_url: "https://www.oddshistory.io/match/1",
  competition: "Premier League",
  bookmaker: "pinnacle" as string | null,
  quote_phase: "closing" as string | null,
  kickoff_at: kickoff as Date | null,
  home_team: "Newcastle United",
  away_team: "Arsenal",
  home_goals: 2 as number | null,
  away_goals: 1 as number | null,
  received_at: new Date("2026-12-01T10:00:00Z"),
};
/** The provider's own capture of it. */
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
const odds = [price("asian_handicap", "0", "home", "1.9500")];

const imported = (input: typeof row, prices: unknown[]) => {
  const outcome = toCapture(input, prices, identities);
  if ("reason" in outcome) throw new Error(`rejected: ${outcome.reason}`);
  return outcome;
};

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
    expect(imported(row, odds).capture).toMatchObject({
      sourceRecord: "odds_collector:capture:5",
      source: "odds_history",
      bookmaker: "pinnacle",
      fixture: { homeTeam: "Newcastle Utd", nameSource: "primatips" },
      prices: [{ market: "asian_handicap", line: "0", outcome: "home", price: "1.9500" }],
    });
  });

  it("takes a result only from the provider's own pages", () => {
    expect(imported(row, odds).capture.result).toBeNull();
    expect(imported(primatips, []).capture.result).toEqual({ homeGoals: 2, awayGoals: 1 });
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
    const { capture, dropped } = imported(primatips, all);
    expect(capture.prices.map((p) => p.line)).toEqual(["", "", "", "", "", "", "2.5", "-0.25"]);
    expect(dropped).toEqual([]);
  });

  it.each([
    [price("corners", "9.5", "over"), "unknown market"],
    [price("1x2", "", "home_or_away"), "unknown outcome"],
    [price("totals", "", "over"), "line missing"],
    [price("btts", "0.5", "yes"), "unexpected line"],
    [price("totals", "two", "over"), "invalid line"],
  ])("drops only the price it does not take: %s", (extra, reason) => {
    const { capture, dropped } = imported(primatips, [price("1x2", "", "home"), extra]);
    expect(capture.prices).toHaveLength(1);
    expect(dropped).toEqual([expect.objectContaining({ captureId: 5n, reason })]);
  });

  it("drops a price of a market it does not take before checking the price itself", () => {
    const { capture, dropped } = imported(primatips, [
      price("1x2", "", "home"),
      price("corners", "9.5", "over", "1.0000"),
      price("corners", "9.5", "under", "bad"),
    ]);
    expect(capture.prices).toHaveLength(1);
    expect(dropped).toHaveLength(2);
  });

  it.each([
    ["no kickoff", { ...row, kickoff_at: null }, odds, false, undefined],
    [
      "no provider capture with a kickoff for the fixture",
      { ...row, fixture_id: crypto.randomUUID() },
      odds,
      true,
      undefined,
    ],
    ["unknown source", { ...row, source_url: "https://sgodds.com/1" }, odds, true, "error"],
    ["unsupported quote phase", { ...row, quote_phase: "live" }, odds, true, "error"],
    ["unsupported quote phase", { ...row, quote_phase: null }, odds, true, "error"],
    ["unsupported quote phase", { ...primatips, quote_phase: "closing" }, odds, true, "error"],
    [
      "kickoff differs from the provider's",
      { ...row, kickoff_at: new Date(kickoff.getTime() + 37 * 3_600_000) },
      odds,
      true,
      "error",
    ],
    ["score received by kickoff", { ...primatips, received_at: kickoff }, odds, false, undefined],
    ["invalid price row", row, [{ ...price("1x2", "", "home"), price: 1.95 }], true, "error"],
    ["price not above 1", row, [price("1x2", "", "home", "1.0000")], false, undefined],
    [
      "repeated price",
      row,
      [price("totals", "2.5", "over"), price("totals", "2.50", "over")],
      false,
      "error",
    ],
  ])("rejects: %s", (reason, input, prices, retryable, level) => {
    const outcome = toCapture(input, prices, identities);
    expect(outcome).toMatchObject({ captureId: 5n, reason, retryable });
    expect("level" in outcome ? outcome.level : undefined).toBe(level);
  });

  it("holds back a competition that is not allow-listed, for a person to check", () => {
    const cup = new Map([[fixtureId, { ...identity, championship: "fa-cup-england" }]]);
    expect(toCapture(primatips, [], cup)).toMatchObject({
      reason:
        "competition not allow-listed; check its results are regular-time scores before adding",
      retryable: true,
      level: "error",
    });
  });

  it("allows an Odds History kickoff within 36 hours of the provider's", () => {
    const near = { ...row, kickoff_at: new Date(kickoff.getTime() + 35 * 3_600_000) };
    expect(toCapture(near, odds, identities)).not.toHaveProperty("reason");
  });
});
