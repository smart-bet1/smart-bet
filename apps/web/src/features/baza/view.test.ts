import { type MatchGridRow, type MatchSummary, matchGridColumns } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";
import {
  apiQueryOf,
  bazaHref,
  bazaSearchFrom,
  chartOutcomeOf,
  droppedBySwitchOf,
  droppedFromLinkOf,
  equityPointsOf,
  gridFiltersOf,
  missingTwinValuesOf,
  modeOf,
  nextDay,
  refusalsOf,
  savedFilterStateOf,
  summaryCardsOf,
  summaryQueryOf,
  summarySearchOf,
  twinMarketsOf,
  twinValueOf,
  withFilters,
  withGridFilters,
  withMode,
  withTwinMarkets,
  withTwinsOf,
} from "./view.ts";

const TEAM = "0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const CHAMPIONSHIP = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

describe("the URL and the API query", () => {
  it("reads single, non-empty values of known keys only", () => {
    expect(
      bazaSearchFrom({ home: " 2,1 ", draw: "", away: ["1", "2"], unknown: "x", teamId: TEAM }),
    ).toEqual({ home: "2,1", teamId: TEAM });
  });

  it("sends odds as typed, comma included, and the days as instants in the user's zone", () => {
    const search = bazaSearchFrom({
      home: "2,1",
      over2_5: "1.9",
      championshipId: CHAMPIONSHIP,
      teamId: TEAM,
      side: "away",
      from: "2025-03-01",
      to: "2025-03-31",
    });
    expect(apiQueryOf(search, "Europe/Moscow")).toEqual({
      home: "2,1",
      over2_5: "1.9",
      championshipId: CHAMPIONSHIP,
      teamId: TEAM,
      side: "away",
      from: "2025-02-28T21:00:00.000Z",
      to: "2025-03-31T21:00:00.000Z",
    });
  });

  it.each([
    ["UTC", "2025-03-01T00:00:00.000Z", "2025-04-01T00:00:00.000Z"],
    ["Europe/Moscow", "2025-02-28T21:00:00.000Z", "2025-03-31T21:00:00.000Z"],
    ["Asia/Tokyo", "2025-02-28T15:00:00.000Z", "2025-03-31T15:00:00.000Z"],
    // 9 March 2025 is the spring DST change: EST before, EDT after.
    ["America/New_York", "2025-03-01T05:00:00.000Z", "2025-04-01T04:00:00.000Z"],
  ])("reads the days of 1–31 March 2025 in %s", (timeZone, from, to) => {
    expect(apiQueryOf({ from: "2025-03-01", to: "2025-03-31" }, timeZone)).toEqual({ from, to });
  });

  it("sends a value that is not a date as typed, for the API to refuse", () => {
    expect(apiQueryOf({ from: "31.03.2025", to: "2025-02-30" }, "Europe/Moscow")).toEqual({
      from: "31.03.2025",
      to: "2025-02-30",
    });
  });

  it("passes the cursor and asOf on as they are", () => {
    const cursor = `2026-12-10T10:00:00.000Z_2025-03-01T18:00:00.000Z_${TEAM}`;
    expect(apiQueryOf({ cursor, asOf: "2026-12-10T10:00:00.000Z" }, "Europe/Moscow")).toEqual({
      cursor,
      asOf: "2026-12-10T10:00:00.000Z",
    });
  });

  it.each([
    ["2025-03-31", "2025-04-01"],
    ["2024-02-28", "2024-02-29"],
    ["2025-12-31", "2026-01-01"],
    // Not a date: the API refuses it and says so under the kickoff column.
    ["2025-02-30", "2025-02-30"],
    ["31.03.2025", "31.03.2025"],
  ])("the day after %s is %s", (date, next) => {
    expect(nextDay(date)).toBe(next);
  });

  it("builds the same URL for the same search, whatever the order of its keys", () => {
    expect(bazaHref({ teamId: TEAM, home: "2,1", cursor: "c" })).toBe(
      bazaHref({ cursor: "c", home: "2,1", teamId: TEAM }),
    );
    expect(bazaHref({})).toBe("/baza");
  });

  it("restores a search from its own URL", () => {
    const search = {
      home: "2,1",
      teamId: TEAM,
      side: "home",
      from: "2025-03-01",
      to: "2025-03-31",
      cursor: "c",
    };
    const href = bazaHref(search);
    const params = Object.fromEntries(new URL(href, "http://web.test").searchParams);
    expect(bazaSearchFrom(params)).toEqual(search);
  });
});

describe("the grid's filter row", () => {
  it("shows the odds and the kickoff range of the search", () => {
    expect(gridFiltersOf({ home: "2,1", from: "2025-03-01", teamId: TEAM })).toEqual({
      home: "2,1",
      kickoff: { from: "2025-03-01", to: "" },
    });
  });

  it("replaces the row's filters, keeps the others and starts from the first page", () => {
    const search = { home: "2", draw: "3", teamId: TEAM, side: "home", cursor: "c" };
    expect(
      withGridFilters(search, { draw: "3,4", kickoff: { from: "", to: "2025-03-31" } }),
    ).toEqual({ teamId: TEAM, side: "home", draw: "3,4", to: "2025-03-31" });
  });

  it("round-trips through the URL", () => {
    const grid = { away: "1,85", kickoff: { from: "2025-03-01", to: "2025-03-31" } };
    expect(gridFiltersOf(withGridFilters({}, grid))).toEqual(grid);
  });
});

describe("the championship and team filters", () => {
  it("set a filter and start from the first page", () => {
    expect(withFilters({ home: "2", cursor: "c" }, { teamId: TEAM })).toEqual({
      home: "2",
      teamId: TEAM,
    });
  });

  it("start another team from either side, keeping the side of the same team", () => {
    const other = "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a";
    expect(withFilters({ teamId: TEAM, side: "away" }, { teamId: other })).toEqual({
      teamId: other,
    });
    expect(withFilters({ teamId: TEAM, side: "away" }, { teamId: TEAM })).toEqual({
      teamId: TEAM,
      side: "away",
    });
    expect(withFilters({ teamId: TEAM }, { teamId: other, side: "home" })).toEqual({
      teamId: other,
      side: "home",
    });
  });

  it("drop the side with the team", () => {
    expect(withFilters({ teamId: TEAM, side: "away" }, { teamId: undefined })).toEqual({});
  });
});

describe("refused fields", () => {
  it("go under their grid column, or above the grid", () => {
    expect(refusalsOf(["home", "to", "teamId", "side", "cursor"])).toEqual({
      columns: { home: "odds", kickoff: "kickoff" },
      others: ["team", "link"],
    });
  });
});

const FIXTURE = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";
const OTHER_FIXTURE = "3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f";

const noBets = {
  bets: 0,
  wins: 0,
  losses: 0,
  voids: 0,
  profit: "0",
  smallSample: true,
  equityCurve: { match: [], profit: [] },
};

function summaryWith(outcomes: Partial<MatchSummary["outcomes"]>): MatchSummary {
  return {
    asOf: "2026-12-10T10:00:00.000Z",
    smallSampleThreshold: 30,
    matchCount: 2,
    matches: [
      { id: FIXTURE, kickoffAt: "2025-03-01T15:00:00.000Z" },
      { id: OTHER_FIXTURE, kickoffAt: "2025-03-08T18:30:00.000Z" },
    ],
    outcomes: {
      ...Object.fromEntries(matchGridColumns.map((column) => [column, noBets])),
      ...outcomes,
    } as MatchSummary["outcomes"],
  };
}

describe("the summary and its chart", () => {
  it("keeps the chosen outcome in the URL but never sends it to the API", () => {
    const search = bazaSearchFrom({ home: "2,1", chart: "draw" });
    expect(search).toEqual({ home: "2,1", chart: "draw" });
    expect(apiQueryOf(search, "UTC")).toEqual({ home: "2,1" });
    expect(bazaHref(search)).toBe("/baza?home=2%2C1&chart=draw");
  });

  it("keeps the chosen outcome when the grid's filters change", () => {
    expect(withGridFilters({ chart: "draw", home: "2" }, { home: "3" })).toEqual({
      chart: "draw",
      home: "3",
    });
    expect(withFilters({ chart: "draw" }, { teamId: TEAM })).toEqual({
      chart: "draw",
      teamId: TEAM,
    });
  });

  it("asks for the summary with the grid's filters, without its page", () => {
    const search = { home: "2,1", to: "2025-03-31", chart: "draw", cursor: "c" };
    const { cursor: _page, ...grid } = apiQueryOf(search, "Europe/Moscow");
    expect(summaryQueryOf(search, "Europe/Moscow")).toEqual(grid);
    expect(grid).toEqual({ home: "2,1", to: "2025-03-31T21:00:00.000Z" });
  });

  it("reads the summary as of the moment the grid's page shows, first page or later", () => {
    const asOf = "2026-12-10T10:00:00.000Z";
    const cursor = `${asOf}_2025-03-01T15:00:00.000Z_${FIXTURE}`;
    expect(summaryQueryOf(summarySearchOf({ home: "2" }, asOf), "UTC")).toEqual({
      home: "2",
      asOf,
    });
    expect(summaryQueryOf(summarySearchOf({ cursor, home: "2" }, asOf), "UTC")).toEqual({
      home: "2",
      asOf,
    });
  });

  it("draws the outcome in the URL, or the first column for none or an unknown one", () => {
    expect(chartOutcomeOf({ chart: "over2_5" })).toBe("over2_5");
    expect(chartOutcomeOf({})).toBe("home");
    expect(chartOutcomeOf({ chart: "nope" })).toBe("home");
  });

  it("gives each point of the curve its bet number and kickoff, profits as the API sent them", () => {
    const summary = summaryWith({
      draw: {
        ...noBets,
        bets: 2,
        wins: 1,
        losses: 1,
        profit: "1.25",
        equityCurve: { match: [0, 1], profit: ["-1", "1.25"] },
      },
    });
    expect(equityPointsOf(summary, "draw")).toEqual([
      { bet: 1, kickoffAt: "2025-03-01T15:00:00.000Z", profit: "-1" },
      { bet: 2, kickoffAt: "2025-03-08T18:30:00.000Z", profit: "1.25" },
    ]);
    expect(equityPointsOf(summary, "home")).toEqual([]);
  });

  it("refuses a curve that names a match the summary lacks", () => {
    const summary = summaryWith({
      draw: { ...noBets, bets: 1, equityCurve: { match: [5], profit: ["-1"] } },
    });
    expect(equityPointsOf(summary, "draw")).toBeNull();
  });

  it("gives a card per grid column, with no value for an outcome without bets", () => {
    const summary = summaryWith({ away: { ...noBets, bets: 2, profit: "-2" } });
    const cards = summaryCardsOf(summary);
    expect(cards.map((card) => card.column)).toEqual([...matchGridColumns]);
    expect(cards.find((card) => card.column === "away")).toEqual({
      column: "away",
      profit: "-2",
      bets: 2,
    });
    expect(cards[0]).toEqual({ column: "home", profit: null, bets: 0 });
  });
});

describe("savedFilterStateOf", () => {
  it("keeps the filters, days as instants in the user's zone, and drops asOf, page and chart", () => {
    expect(
      savedFilterStateOf(
        {
          home: "2,1",
          championshipId: CHAMPIONSHIP,
          teamId: TEAM,
          side: "home",
          from: "2025-03-01",
          to: "2025-03-31",
          asOf: "2025-04-01T00:00:00.000Z",
          cursor: "c",
          chart: "draw",
        },
        "Europe/Moscow",
      ),
    ).toEqual({
      version: 1,
      filters: {
        home: "2,1",
        championshipId: CHAMPIONSHIP,
        teamId: TEAM,
        side: "home",
        from: "2025-02-28T21:00:00.000Z",
        to: "2025-03-31T21:00:00.000Z",
      },
    });
  });
});

describe("the twins mode", () => {
  const twins = { mode: "twins", home: "2.1", draw: "3,4", away: "3.2" };

  it("keeps mode and markets through the URL, in a fixed order", () => {
    const search = {
      mode: "twins",
      markets: "home",
      home: "2.1",
      championshipId: CHAMPIONSHIP,
      cursor: "c",
    };
    const href = bazaHref(search);
    expect(href).toBe(
      `/baza?cursor=c&championshipId=${CHAMPIONSHIP}&mode=twins&markets=home&home=2.1`,
    );
    const back = bazaSearchFrom(Object.fromEntries(new URL(href, "http://web").searchParams));
    expect(back).toEqual({
      mode: "twins",
      markets: "home",
      championshipId: CHAMPIONSHIP,
      cursor: "c",
      home: "2.1",
    });
    expect(bazaHref(back)).toBe(href);
  });

  it("reads anything but twins as a corridor, without markets", () => {
    expect(bazaSearchFrom({ mode: "corridor", markets: "home", home: "2" })).toEqual({ home: "2" });
    expect(bazaSearchFrom({ mode: "other", draw: "3" })).toEqual({ draw: "3" });
    expect(modeOf({ mode: "twins" })).toBe("twins");
    expect(modeOf({})).toBe("corridor");
  });

  it("drops odds outside the chosen markets from a twins link, as the API refuses them", () => {
    expect(bazaSearchFrom({ ...twins, over2_5: "1.9" })).toEqual(twins);
    expect(bazaSearchFrom({ ...twins, markets: "draw" })).toEqual({
      mode: "twins",
      markets: "draw",
      draw: "3,4",
    });
  });

  it("compares 1X2 unless the URL names markets, kept as written for the API to check", () => {
    expect(twinMarketsOf({ mode: "twins" })).toEqual(["home", "draw", "away"]);
    expect(twinMarketsOf({ mode: "twins", markets: "over2_5, bttsYes" })).toEqual([
      "over2_5",
      "bttsYes",
    ]);
    expect(twinMarketsOf({ mode: "twins", markets: "nope" })).toEqual(["nope"]);
  });

  it("sends a complete twins search with its mode and markets", () => {
    expect(apiQueryOf({ ...twins, markets: "home,draw,away", chart: "draw" }, "UTC")).toEqual({
      ...twins,
      markets: "home,draw,away",
    });
    expect(summaryQueryOf({ ...twins, cursor: "c" }, "UTC")).toEqual(twins);
  });

  it("lists the matches by the other filters while a chosen market has no value", () => {
    const search = { mode: "twins", home: "2.1", championshipId: CHAMPIONSHIP, cursor: "c" };
    expect(missingTwinValuesOf(search)).toEqual(["draw", "away"]);
    expect(apiQueryOf(search, "UTC")).toEqual({ championshipId: CHAMPIONSHIP, cursor: "c" });
    expect(missingTwinValuesOf({ home: "2.1" })).toEqual([]);
  });

  it("keeps the other filters and the shared odds when switching, from the first page", () => {
    const corridor = {
      championshipId: CHAMPIONSHIP,
      teamId: TEAM,
      side: "home",
      from: "2025-03-01",
      to: "2025-03-31",
      chart: "draw",
      cursor: "c",
      home: "2,1",
      over2_5: "1.9",
      bttsYes: "1.7",
    };
    expect(droppedBySwitchOf(corridor)).toEqual(["over2_5", "bttsYes"]);
    const { cursor: _page, over2_5: _over, bttsYes: _btts, ...kept } = corridor;
    const toTwins = withMode(corridor, "twins");
    expect(toTwins).toEqual({ ...kept, mode: "twins" });
    expect(withMode({ ...toTwins, markets: "home", cursor: "c" }, "corridor")).toEqual(kept);
  });

  it("changes the markets, dropping values outside them, 1X2 left out of the URL", () => {
    expect(withTwinMarkets({ ...twins, cursor: "c" }, ["draw"])).toEqual({
      mode: "twins",
      markets: "draw",
      draw: "3,4",
    });
    expect(withTwinMarkets({ mode: "twins", markets: "draw" }, ["home", "draw", "away"])).toEqual({
      mode: "twins",
    });
  });

  it("cuts a price to the thousandth, never rounding, without trailing zeros", () => {
    expect(twinValueOf("2.1005")).toBe("2.1");
    expect(twinValueOf("2.1009")).toBe("2.1");
    expect(twinValueOf("1.7000")).toBe("1.7");
    expect(twinValueOf("3.0000")).toBe("3");
    expect(twinValueOf("12.3456")).toBe("12.345");
  });

  const row = {
    id: "0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5c",
    kickoffAt: "2025-03-08T18:00:00.000Z",
    championship: { id: CHAMPIONSHIP, name: "League" },
    home: { id: TEAM, name: "Alpha" },
    away: { id: TEAM, name: "Beta" },
    result: { homeGoals: 2, awayGoals: 1 },
    odds: {
      ...Object.fromEntries(matchGridColumns.map((c) => [c, "1.9000"])),
      home: "2.1005",
      over2_5: null,
    },
    outcomes: Object.fromEntries(matchGridColumns.map((c) => [c, "loss"])),
  } as MatchGridRow;

  it("fills a match's prices on the chosen markets for its twins, the other filters kept", () => {
    const search = { championshipId: CHAMPIONSHIP, home: "1.5", bttsYes: "2", cursor: "c" };
    expect(withTwinsOf(search, row)).toEqual({
      championshipId: CHAMPIONSHIP,
      mode: "twins",
      home: "2.1",
      draw: "1.9",
      away: "1.9",
    });
    expect(withTwinsOf({ mode: "twins", markets: "draw" }, row)).toEqual({
      mode: "twins",
      markets: "draw",
      draw: "1.9",
    });
  });

  it("finds no twins of a match without a price on a chosen market", () => {
    expect(withTwinsOf({ mode: "twins", markets: "over2_5" }, row)).toBeNull();
  });

  it("keeps mode and markets when the grid's filter row changes", () => {
    expect(withGridFilters({ mode: "twins", markets: "home", home: "2" }, { home: "2.2" })).toEqual(
      {
        mode: "twins",
        markets: "home",
        home: "2.2",
      },
    );
  });

  it("names the odds a pasted twins link carried outside its markets", () => {
    expect(droppedFromLinkOf({ ...twins, over2_5: "1.9", bttsNo: "2" })).toEqual([
      "over2_5",
      "bttsNo",
    ]);
    expect(droppedFromLinkOf({ mode: "twins", markets: "home", home: "2", draw: "3" })).toEqual([
      "draw",
    ]);
    expect(droppedFromLinkOf({ home: "2", over2_5: "1.9" })).toEqual([]);
  });
});
