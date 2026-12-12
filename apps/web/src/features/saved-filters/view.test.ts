import { describe, expect, it } from "vitest";
import { conditionsOf, cursorFrom, savedFiltersHref } from "./view.ts";

describe("a saved filter's conditions", () => {
  it("are none for a filter of every match", () => {
    expect(conditionsOf({}, "UTC")).toEqual([]);
  });

  it("list odds in grid column order, then championship, team and kickoff days in the zone", () => {
    expect(
      conditionsOf(
        {
          draw: "3,4",
          home: "2.1",
          championshipId: "e2e0b0a0-0000-4000-8000-000000000001",
          teamId: "e2e0b0a0-0000-4000-8000-000000000011",
          side: "away",
          from: "2025-02-28T21:00:00.000Z",
          to: "2025-03-10T21:00:00.000Z",
        },
        "Europe/Moscow",
      ),
    ).toEqual([
      { kind: "odds", column: "home", value: "2.1" },
      { kind: "odds", column: "draw", value: "3.4" },
      { kind: "championship" },
      { kind: "team", side: "away" },
      { kind: "kickoff", from: { day: "2025-03-01" }, to: { day: "2025-03-10" } },
    ]);
  });

  it("read a team without a side as either side, and a bound off a day's start as its moment", () => {
    expect(
      conditionsOf(
        { teamId: "e2e0b0a0-0000-4000-8000-000000000011", to: "2025-03-10T21:00:00.000Z" },
        "UTC",
      ),
    ).toEqual([
      { kind: "team", side: "either" },
      { kind: "kickoff", from: null, to: { instant: "2025-03-10T21:00:00.000Z" } },
    ]);
  });
});

describe("a saved rolling period", () => {
  it("is a condition by its name, not by days", () => {
    expect(conditionsOf({ period: "3m", home: "2.1" }, "UTC")).toEqual([
      { kind: "odds", column: "home", value: "2.1" },
      { kind: "period", period: "3m" },
    ]);
  });
});

describe("the list's pages", () => {
  const cursor = "2026-12-10T10:00:00.000Z_2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";

  it("link the first page without a cursor and a later one with it", () => {
    expect(savedFiltersHref()).toBe("/saved-filters");
    expect(savedFiltersHref(cursor)).toBe(
      "/saved-filters?cursor=2026-12-10T10%3A00%3A00.000Z_2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
    );
  });

  it("take one non-empty cursor from the query", () => {
    expect(cursorFrom({ cursor })).toBe(cursor);
    expect(cursorFrom({ cursor: " " })).toBeUndefined();
    expect(cursorFrom({ cursor: [cursor, cursor] })).toBeUndefined();
    expect(cursorFrom({})).toBeUndefined();
  });
});
