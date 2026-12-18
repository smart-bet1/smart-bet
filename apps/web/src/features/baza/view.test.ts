import { type MatchGridRow, type MatchSummary, matchGridColumns } from "@smart-bet/contracts";
import { describe, expect, it } from "vitest";
import {
  apiQueryOf,
  appliedFilterChange,
  bazaHref,
  bazaSearchFrom,
  chartOutcomeOf,
  datesChoiceOf,
  equityPointsOf,
  gridFiltersOf,
  isLaterPage,
  isOddsPicked,
  nameOf,
  nextDay,
  oddsToneOf,
  opensNewView,
  pageLinksOf,
  periodDaysOf,
  refusalsOf,
  resolvedSearchOf,
  savedFilterStateOf,
  summaryCardsOf,
  summaryQueryOf,
  summarySearchOf,
  turnsPage,
  unreadableOddsOf,
  withDates,
  withFilters,
  withGridFilters,
  withNamesOf,
  withOddsPicked,
  withoutDates,
  withoutTrailingZeros,
  withPeriod,
  withUnreadableOdds,
} from "./view.ts";

const TEAM = "0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const CHAMPIONSHIP = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const NOW = Date.parse("2026-12-12T12:00:00.000Z");

describe("appliedFilterChange", () => {
  const change = (
    before: Parameters<typeof appliedFilterChange>[0],
    after: Parameters<typeof appliedFilterChange>[1],
  ) => appliedFilterChange(before, after, "America/New_York", NOW);

  it("sends only effective wire filters, including exact odds and the DST-aware date range", () => {
    expect(
      change(
        {},
        {
          cursor: "not-a-filter",
          chart: "draw",
          asOf: "2025-03-01T00:00:00Z",
          teamId: TEAM.toUpperCase(),
          side: "either",
          home: "00002,0001 ",
          from: "2025-03-09",
          to: "2025-03-09",
        },
      ),
    ).toEqual({
      teamId: TEAM,
      home: "2.0001",
      from: "2025-03-09T05:00:00.000Z",
      to: "2025-03-10T04:00:00.000Z",
    });
  });

  it("does not send equivalent non-default filters", () => {
    expect(
      change(
        { home: "00002,1000", teamId: TEAM, side: "either", from: "2025-03-09", chart: "draw" },
        { home: "2.1", teamId: TEAM.toUpperCase(), from: "2025-03-09T00:00:00-05:00", cursor: "c" },
      ),
    ).toBeNull();
  });

  it("does not send a clearing to default or values GET would refuse", () => {
    expect(change({ home: "2.1" }, { chart: "draw" })).toBeNull();
    expect(change({ championshipId: CHAMPIONSHIP }, { home: "1.0000" })).toBeNull();
    expect(change({}, { side: "away", home: "2.1" })).toBeNull();
    expect(change({}, { from: "2025-03-10", to: "2025-03-09" })).toBeNull();
    expect(change({ home: "2.1" }, { home: "2.1", asOf: "2025-03-01T00:00:00Z" })).toBeNull();
  });

  it("compares to the immediately preceding dispatch, even when the same filter recurs", () => {
    const a = { home: "2.0001" };
    const b = { home: "2.0002" };
    expect(change({}, a)).toEqual(a);
    expect(change(a, b)).toEqual(b);
    expect(change(b, a)).toEqual(a);
    expect(change(a, a)).toBeNull();
  });
});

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
  it("shows the odds of the search, not its dates", () => {
    expect(gridFiltersOf({ home: "2,1", from: "2025-03-01", teamId: TEAM })).toEqual({
      home: "2,1",
    });
  });

  it("replaces the row's filters, keeps the others and the dates, from the first page", () => {
    const search = { home: "2", draw: "3", teamId: TEAM, side: "home", to: "2025-03-31" };
    expect(withGridFilters({ ...search, cursor: "c" }, { draw: "3,4" })).toEqual({
      teamId: TEAM,
      side: "home",
      draw: "3,4",
      to: "2025-03-31",
    });
    expect(withGridFilters({ period: "7d", home: "2" }, { home: "2.2" })).toEqual({
      period: "7d",
      home: "2.2",
    });
  });

  it("does not send odds the API would refuse: the last value sent stays", () => {
    const search = { home: "2,1", teamId: TEAM };
    expect(withGridFilters(search, { home: "abc", draw: "1", away: "3,4" })).toEqual({
      home: "2,1",
      teamId: TEAM,
      away: "3,4",
    });
  });

  it("names the odds columns whose typed value the API would refuse", () => {
    expect(
      unreadableOddsOf({ home: "abc", draw: "1", away: " 2,1 ", over2_5: "", under2_5: "1.0001" }),
    ).toEqual({ home: "odds", draw: "odds" });
  });

  it("follows the URL but keeps the odds typed that were not sent", () => {
    expect(withUnreadableOdds({ home: "3,4" }, { home: "3,4", draw: "abc", away: "2" })).toEqual({
      home: "3,4",
      draw: "abc",
    });
  });

  it("round-trips through the URL", () => {
    const grid = { away: "1,85", home: "2" };
    expect(gridFiltersOf(withGridFilters({}, grid))).toEqual(grid);
  });
});

describe("a click on an odds cell", () => {
  const search = {
    championshipId: CHAMPIONSHIP,
    teamId: TEAM,
    side: "home",
    from: "2025-03-01",
    to: "2025-03-31",
    home: "2,1",
    draw: "3.4",
    chart: "draw",
    cursor: "c",
  };
  const pick = (column: "home" | "away", price: string) =>
    withGridFilters(search, withOddsPicked(gridFiltersOf(search), column, price));

  it("adds the price to its column, keeps every other filter and starts from the first page", () => {
    expect(pick("away", "1.8500")).toEqual({
      championshipId: CHAMPIONSHIP,
      teamId: TEAM,
      side: "home",
      from: "2025-03-01",
      to: "2025-03-31",
      home: "2,1",
      draw: "3.4",
      away: "1.85",
      chart: "draw",
    });
    expect(pick("away", "1.8000")).toMatchObject({ away: "1.80" });
  });

  it("replaces a different value already in its own column", () => {
    expect(pick("home", "2.1005")).toMatchObject({ home: "2.1005", draw: "3.4" });
  });

  it.each(["2.1", "2.10", "2.1000", "2,1", " 2.1 ", "02.10"])(
    "removes its column's filter when it holds the same price, typed as %j",
    (typed) => {
      const row = withOddsPicked({ ...gridFiltersOf(search), home: typed }, "home", "2.1000");
      expect(row).not.toHaveProperty("home");
      expect(withGridFilters(search, row)).toEqual({
        championshipId: CHAMPIONSHIP,
        teamId: TEAM,
        side: "home",
        from: "2025-03-01",
        to: "2025-03-31",
        draw: "3.4",
        chart: "draw",
      });
    },
  );

  it("adds again after a removal", () => {
    const once = withOddsPicked({}, "home", "2.1000");
    const twice = withOddsPicked(once, "home", "2.1000");
    expect(once).toEqual({ home: "2.10" });
    expect(twice).toEqual({});
    expect(withOddsPicked(twice, "home", "2.1000")).toEqual({ home: "2.10" });
  });

  it("puts the price as the cell shows it, every significant digit kept", () => {
    expect(withOddsPicked({}, "home", "12.3456")).toEqual({ home: "12.3456" });
    expect(withOddsPicked({}, "asianHome0", "1.4540")).toEqual({ asianHome0: "1.454" });
    expect(withOddsPicked({}, "home", "3.0000")).toEqual({ home: "3.00" });
    expect(bazaHref(withGridFilters({}, withOddsPicked({}, "home", "2.1000")))).toMatch(
      /[?&]home=2\.10(?:&|$)/,
    );
  });

  it("leaves a price the API would refuse in the row, unsent, like typed odds", () => {
    const row = withOddsPicked(gridFiltersOf(search), "away", "1.0000");
    expect(unreadableOddsOf(row)).toEqual({ away: "odds" });
    expect(withGridFilters(search, row)).not.toHaveProperty("away");
  });

  it("is an applied filter change, as typing the value would be", () => {
    expect(appliedFilterChange(search, pick("away", "1.8500"), "UTC", NOW)).toMatchObject({
      away: "1.85",
    });
  });
});

describe("isOddsPicked", () => {
  it.each([
    ["2.1", "2.1000", true],
    ["2.10", "2.1", true],
    ["2,1000", "2.1", true],
    ["10", "10.0000", true],
    ["2.1", "2.1005", false],
    ["2.1", "12.1", false],
    ["21", "2.1", false],
    ["", "2.1", false],
    ["abc", "2.1", false],
    ["2.", "2.0000", true],
  ])("filter %j and price %j → %s", (typed, price, expected) => {
    expect(isOddsPicked({ home: typed }, "home", price)).toBe(expected);
  });

  it("is false for a column without a filter or with a date range", () => {
    expect(isOddsPicked({}, "home", "2.1")).toBe(false);
    expect(isOddsPicked({ home: { from: "2.1", to: "" } }, "home", "2.1")).toBe(false);
  });
});

describe("withoutTrailingZeros", () => {
  it.each([
    ["2.1000", "2.1"],
    ["2.0000", "2"],
    ["1.8500", "1.85"],
    ["10.0500", "10.05"],
    ["10.0000", "10"],
    ["100", "100"],
    ["2.1005", "2.1005"],
  ])("%s → %s", (price, expected) => {
    expect(withoutTrailingZeros(price)).toBe(expected);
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

describe("a new view", () => {
  it("opens on another page, championship, team or side", () => {
    expect(opensNewView({ home: "2" }, { home: "2", cursor: "c" })).toBe(true);
    expect(opensNewView({ home: "2", cursor: "c" }, { home: "2", before: "b" })).toBe(true);
    expect(opensNewView({ home: "2" }, { home: "2", championshipId: CHAMPIONSHIP })).toBe(true);
    expect(opensNewView({ teamId: TEAM }, { teamId: TEAM, side: "home" })).toBe(true);
    // A click while typing is still waiting sends both: the click opens another view.
    expect(opensNewView({ home: "2" }, { home: "3", teamId: TEAM })).toBe(true);
  });

  it("does not open when the filter row is typed in, even when that leaves a later page", () => {
    expect(opensNewView({ home: "2", cursor: "c" }, { home: "3" })).toBe(false);
    expect(opensNewView({}, { from: "2025-03-01" })).toBe(false);
    expect(opensNewView({ home: "2" }, { home: "2", chart: "draw" })).toBe(false);
  });
});

describe("a page turn", () => {
  it("changes only the page: next, previous or first, the chart kept", () => {
    const search = { home: "2", chart: "draw" };
    expect(turnsPage(search, { ...search, cursor: "c" })).toBe(true);
    expect(turnsPage({ ...search, cursor: "c" }, { ...search, before: "b" })).toBe(true);
    expect(turnsPage({ ...search, before: "b" }, search)).toBe(true);
    expect(
      turnsPage({ ...search, cursor: "c" }, { ...search, asOf: "2026-12-10T10:00:00.000Z" }),
    ).toBe(true);
  });

  it("is not a change of filters, chart or nothing", () => {
    expect(turnsPage({ home: "2", cursor: "c" }, { home: "3" })).toBe(false);
    expect(turnsPage({ cursor: "c" }, { cursor: "c", chart: "draw" })).toBe(false);
    expect(turnsPage({ cursor: "c" }, { cursor: "c" })).toBe(false);
  });

  it("leaves the first page only for a cursor or before", () => {
    expect(isLaterPage({ home: "2", chart: "draw", asOf: "2026-12-10T10:00:00.000Z" })).toBe(false);
    expect(isLaterPage({ cursor: "c" })).toBe(true);
    expect(isLaterPage({ before: "b" })).toBe(true);
  });
});

describe("the pager's links", () => {
  const ASOF = "2026-12-10T10:00:00.000Z";
  const ROW = { id: "r" } as MatchGridRow;
  const page = (prevCursor: string | null, nextCursor: string | null, rows = [ROW]) => ({
    asOf: ASOF,
    rows,
    prevCursor,
    nextCursor,
  });
  const search = { home: "2", chart: "draw" };

  it("offers only next on the first page, and nothing on the only one", () => {
    expect(pageLinksOf(search, page(null, "n"))).toEqual({
      first: null,
      previous: null,
      next: { ...search, cursor: "n" },
    });
    expect(pageLinksOf(search, page(null, null))).toEqual({
      first: null,
      previous: null,
      next: null,
    });
  });

  it("offers first, without the page, and previous on a later page", () => {
    expect(pageLinksOf({ ...search, cursor: "c" }, page("p", null))).toEqual({
      first: { ...search, asOf: ASOF },
      previous: { ...search, before: "p" },
      next: null,
    });
  });

  it("offers neither first nor previous when going back reached the first page", () => {
    expect(pageLinksOf({ ...search, before: "b" }, page(null, "n"))).toEqual({
      first: null,
      previous: null,
      next: { ...search, cursor: "n" },
    });
  });

  it("leads back to the first page from a later page that was refused or shows nothing", () => {
    expect(pageLinksOf({ ...search, cursor: "c" }, null).first).toEqual(search);
    expect(pageLinksOf({ ...search, cursor: "c" }, page(null, null, [])).first).toEqual({
      ...search,
      asOf: ASOF,
    });
  });

  it("offers a real first page from a partial page before an old cursor", () => {
    const partial = { ...page(null, "n"), pageInfo: { currentPage: null, totalPages: 2 } };
    expect(pageLinksOf({ ...search, before: "b" }, partial).first).toEqual({
      ...search,
      asOf: ASOF,
    });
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

const OTHER_TEAM = "4d5e6f7a-8b9c-4d0e-8f1a-3b4c5d6e7f8a";

function rowWith(
  odds: Partial<MatchGridRow["odds"]>,
  outcomes: Partial<MatchGridRow["outcomes"]>,
): MatchGridRow {
  return {
    id: "5e6f7a8b-9c0d-4e1f-8a2b-4c5d6e7f8a9b",
    kickoffAt: "2025-03-01T15:00:00.000Z",
    championship: { id: CHAMPIONSHIP, name: "2. Bundesliga" },
    home: { id: TEAM, name: "Energie Cottbus" },
    away: { id: OTHER_TEAM, name: "Osnabruck" },
    result: { homeGoals: 1, awayGoals: 1 },
    odds: odds as MatchGridRow["odds"],
    outcomes: outcomes as MatchGridRow["outcomes"],
  };
}

describe("an odds cell", () => {
  it("is green when its outcome won and it has a price", () => {
    const row = rowWith({ asianHome0: "1.95" }, { asianHome0: "win" });
    expect(oddsToneOf(row, "asianHome0")).toBe("win");
  });

  it("is never green without a price, even when its outcome won", () => {
    const row = rowWith({ asianHome0: null }, { asianHome0: "win", asianAway0: "win" });
    expect(oddsToneOf(row, "asianHome0")).toBeUndefined();
    expect(oddsToneOf(row, "asianAway0")).toBeUndefined();
  });

  it("is not green when its outcome lost or was void", () => {
    const row = rowWith({ home: "2.1", draw: "3.4" }, { home: "loss", draw: "void" });
    expect(oddsToneOf(row, "home")).toBeUndefined();
    expect(oddsToneOf(row, "draw")).toBeUndefined();
  });
});

describe("the championship and team names", () => {
  const row = rowWith({}, {});

  it("are remembered from the rows shown, so a search without rows still names them", () => {
    const known = withNamesOf(new Map(), [row]);
    expect(nameOf(withNamesOf(known, []), "championship", CHAMPIONSHIP)).toBe("2. Bundesliga");
    expect(nameOf(known, "team", OTHER_TEAM)).toBe("Osnabruck");
    expect(nameOf(known, "team", CHAMPIONSHIP)).toBeNull();
  });

  it("keep the same map while the rows name nothing new", () => {
    const known = withNamesOf(new Map(), [row]);
    expect(withNamesOf(known, [row])).toBe(known);
    expect(withNamesOf(known, [])).toBe(known);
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
  equityCurve: { match: [], profit: [] },
};

function summaryWith(outcomes: Partial<MatchSummary["outcomes"]>): MatchSummary {
  return {
    asOf: "2026-12-10T10:00:00.000Z",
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
    const search = { home: "2,1", to: "2025-03-31", chart: "draw", cursor: "c", before: "b" };
    const { cursor: _next, before: _previous, ...grid } = apiQueryOf(search, "Europe/Moscow");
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

describe("an old twins link", () => {
  it("opens as a corridor with every odds value it carries", () => {
    const params = {
      mode: "twins",
      markets: "home",
      championshipId: CHAMPIONSHIP,
      home: "2.1",
      over2_5: "1.9",
    };
    const corridor = { championshipId: CHAMPIONSHIP, home: "2.1", over2_5: "1.9" };
    const search = bazaSearchFrom(params);
    expect(search).toEqual(corridor);
    expect(bazaHref(search)).toBe(`/baza?championshipId=${CHAMPIONSHIP}&home=2.1&over2_5=1.9`);
    expect(apiQueryOf(search, "UTC")).toEqual(corridor);
  });
});

describe("a rolling period", () => {
  // 22:30 UTC on 12 December: already 13 December in Moscow.
  const now = Date.parse("2026-12-12T22:30:00.000Z");

  it("is kept from the URL only when the page knows it and no range is given", () => {
    expect(bazaSearchFrom({ period: "30d" })).toEqual({ period: "30d" });
    expect(bazaSearchFrom({ period: "1y" })).toEqual({});
    expect(bazaSearchFrom({ period: "7d", from: "2025-03-01" })).toEqual({ from: "2025-03-01" });
    expect(bazaSearchFrom({ period: "7d", to: "2025-03-01" })).toEqual({ to: "2025-03-01" });
  });

  it("is asked of the API as the days it covers through today in the user's zone", () => {
    const search = { championshipId: CHAMPIONSHIP, period: "7d" };
    expect(resolvedSearchOf(search, "Europe/Moscow", now)).toEqual({
      championshipId: CHAMPIONSHIP,
      from: "2026-12-07",
      to: "2026-12-13",
    });
    expect(apiQueryOf(resolvedSearchOf(search, "Europe/Moscow", now), "Europe/Moscow")).toEqual({
      championshipId: CHAMPIONSHIP,
      from: "2026-12-06T21:00:00.000Z",
      to: "2026-12-13T21:00:00.000Z",
    });
    // The same link a week later covers that week.
    const later = now + 7 * 24 * 3_600_000;
    expect(resolvedSearchOf(search, "Europe/Moscow", later)).toMatchObject({
      from: "2026-12-14",
      to: "2026-12-20",
    });
  });

  it("ends on the day of the moment the URL pins", () => {
    expect(
      resolvedSearchOf({ period: "ytd", asOf: "2025-03-12T12:00:00.000Z" }, "UTC", now),
    ).toEqual({ asOf: "2025-03-12T12:00:00.000Z", from: "2025-01-01", to: "2025-03-12" });
  });

  it("is never sent to the API itself", () => {
    expect(apiQueryOf({ period: "7d" }, "UTC")).toEqual({});
    expect(resolvedSearchOf({ from: "2025-03-01" }, "UTC", now)).toEqual({ from: "2025-03-01" });
    expect(periodDaysOf({ from: "2025-03-01" }, "UTC", now)).toBeNull();
  });

  it("stays in the URL and the page's links", () => {
    const search = { period: "3m", cursor: "x" };
    expect(bazaHref(search)).toBe("/baza?cursor=x&period=3m");
  });

  it("replaces the range when set, and is replaced by a range the user picks", () => {
    const search = { from: "2025-03-01", to: "2025-03-08", home: "2.1", cursor: "x" };
    expect(withPeriod(search, "30d")).toEqual({ home: "2.1", period: "30d" });
    expect(withDates({ period: "30d", home: "2.1" }, { from: "2026-12-01", to: "" })).toEqual({
      home: "2.1",
      from: "2026-12-01",
    });
  });

  it("is saved as itself, so the filter covers the days up to the day it is opened", () => {
    expect(savedFilterStateOf({ period: "ytd", home: "2.1", asOf: "2025-03-12" }, "UTC")).toEqual({
      version: 1,
      filters: { home: "2.1", period: "ytd" },
    });
  });

  it("counts as an applied filter by the days it covers on the page's day", () => {
    expect(appliedFilterChange({}, { period: "7d" }, "UTC", now)).toEqual({
      from: "2026-12-06T00:00:00.000Z",
      to: "2026-12-13T00:00:00.000Z",
    });
    expect(
      appliedFilterChange({ period: "7d" }, { period: "7d", chart: "draw" }, "UTC", now),
    ).toBeNull();
  });
});

describe("the date filter", () => {
  const from = "2026-12-07T21:30:12.345Z";
  const to = "2026-12-08T22:05:06.000Z";

  it.each([{ from, to }, { from }, { to }])(
    "keeps exact bounds %j in the link and API query after another filter changes",
    (range) => {
      const next = withFilters(withGridFilters(range, { draw: "3.2" }), { teamId: TEAM });
      const params = Object.fromEntries(new URL(bazaHref(next), "http://web.test").searchParams);
      expect(apiQueryOf(bazaSearchFrom(params), "Europe/Moscow")).toEqual({
        ...range,
        draw: "3.2",
        teamId: TEAM,
      });
      expect(withoutDates(next)).toEqual({ draw: "3.2", teamId: TEAM });
    },
  );

  it("sets a range with open ends, from the first page", () => {
    const search = { home: "2.1", cursor: "x", period: "7d" };
    expect(withDates(search, { from: "2025-03-01", to: "2025-03-31" })).toEqual({
      home: "2.1",
      from: "2025-03-01",
      to: "2025-03-31",
    });
    expect(withDates(search, { from: "", to: "2025-03-31" })).toEqual({
      home: "2.1",
      to: "2025-03-31",
    });
  });

  it("is removed with its period or range, keeping the other filters", () => {
    expect(withoutDates({ period: "ytd", home: "2.1", before: "y" })).toEqual({ home: "2.1" });
    expect(withoutDates({ from: "2025-03-01", to: "2025-03-02", teamId: TEAM })).toEqual({
      teamId: TEAM,
    });
  });

  it("names the choice the button shows", () => {
    expect(datesChoiceOf({})).toEqual({ kind: "all" });
    expect(datesChoiceOf({ period: "30d" })).toEqual({ kind: "period", period: "30d" });
    expect(datesChoiceOf({ period: "1y" })).toEqual({ kind: "all" });
    expect(datesChoiceOf({ to: "2025-03-31" })).toEqual({
      kind: "range",
      from: "",
      to: "2025-03-31",
    });
  });
});
