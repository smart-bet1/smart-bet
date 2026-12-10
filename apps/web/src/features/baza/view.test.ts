import { describe, expect, it } from "vitest";
import {
  apiQueryOf,
  bazaHref,
  bazaSearchFrom,
  gridFiltersOf,
  nextDay,
  refusalsOf,
  withFilters,
  withGridFilters,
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
