import { describe, expect, it } from "vitest";
import {
  filterAppliedSchema,
  matchGridCursor,
  matchGridCursorSchema,
  matchGridQuerySchema,
  matchSummaryQuerySchema,
  twinMarketsOf,
} from "./matches.ts";

const id = "0b9c6b8e-3f0a-4c1e-9d2b-7a5e1f2c3d4e";

describe("filterAppliedSchema", () => {
  it("parses the same filter values as GET /api/matches", () => {
    const body = {
      teamId: id,
      side: "away",
      from: "2025-03-01",
      home: "2.10",
      asOf: "2025-04-01T03:00:00+03:00",
    };
    expect(filterAppliedSchema.parse(body)).toEqual(matchGridQuerySchema.parse(body));
  });

  it("does not treat a data moment as a filter", () => {
    expect(filterAppliedSchema.safeParse({ asOf: "2025-04-01T00:00:00Z" }).success).toBe(false);
  });

  it.each(["cursor", "limit", "chart", "mode", "markets", "team", "accountId"])(
    "rejects the non-filter field %s",
    (key) => {
      expect(filterAppliedSchema.safeParse({ home: "2.1", [key]: "value" }).success).toBe(false);
    },
  );
});

describe("matchGridQuerySchema", () => {
  it("reads a comma as the decimal point of an odds filter", () => {
    const query = matchGridQuerySchema.parse({ home: "2,1", over2_5: " 1.95 " });
    expect(query).toMatchObject({ home: "2.1", over2_5: "1.95" });
  });

  it.each(["2.1", "2,1", "1.0001", "10", "99999.9999", "02.5"])("takes odds %j", (home) => {
    expect(matchGridQuerySchema.safeParse({ home }).success).toBe(true);
  });

  it.each([
    "1",
    "1.0",
    "1,0000",
    "0,5",
    "0",
    "abc",
    "2.",
    ".5",
    "2.12345",
    "123456",
    "2.1.1",
    "1e2",
    "-2",
  ])("refuses odds %j", (home) => {
    const result = matchGridQuerySchema.safeParse({ home });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(["home"]);
  });

  it("reads a date as the start of that day in UTC and keeps an instant's offset", () => {
    const query = matchGridQuerySchema.parse({
      from: "2025-03-01",
      to: "2025-03-02T03:00:00+03:00",
      asOf: "2025-04-01T00:00:00Z",
    });
    expect(query.from).toEqual(new Date("2025-03-01T00:00:00.000Z"));
    expect(query.to).toEqual(new Date("2025-03-02T00:00:00.000Z"));
    expect(query.asOf).toEqual(new Date("2025-04-01T00:00:00.000Z"));
  });

  it("takes a team with its side", () => {
    expect(matchGridQuerySchema.parse({ teamId: id, side: "away" })).toMatchObject({
      teamId: id,
      side: "away",
    });
  });

  it.each([
    [{ side: "home" }, "side"],
    [{ teamId: id, side: "both" }, "side"],
    [{ from: "2025-03-02", to: "2025-03-02" }, "to"],
    [{ from: "2025-03-01T00:00:00" }, "from"],
    [{ asOf: "yesterday" }, "asOf"],
    [{ championshipId: "epl" }, "championshipId"],
    [{ limit: "0" }, "limit"],
    [{ limit: "101" }, "limit"],
    [{ cursor: "2025-03-01_x" }, "cursor"],
    [{ home: "2.1".repeat(6) }, "home"],
  ])("refuses %j", (input, field) => {
    const result = matchGridQuerySchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path[0])).toContain(field);
  });
});

describe("matchGridCursor", () => {
  const asOf = "2025-04-01T00:00:00.000Z";
  const cursor = matchGridCursor(asOf, { kickoffAt: "2025-03-01T18:00:00.000Z", id });

  it("round-trips the first page's asOf and the last row's kickoff and ID", () => {
    expect(matchGridCursorSchema.parse(cursor)).toEqual({
      asOf: new Date(asOf),
      kickoffAt: new Date("2025-03-01T18:00:00.000Z"),
      id,
    });
  });

  it.each([
    `2025-03-01T18:00:00.000Z_${id}`,
    `${asOf}_2025-03-01T18:00:00Z_${id}`,
    `${asOf}_2025-13-01T18:00:00.000Z_${id}`,
    `${cursor}_x`,
  ])("refuses %j", (value) => {
    expect(matchGridCursorSchema.safeParse(value).success).toBe(false);
  });

  it("takes an asOf given with the cursor only when it is the same moment", () => {
    expect(matchGridQuerySchema.safeParse({ cursor, asOf }).success).toBe(true);
    expect(
      matchGridQuerySchema.safeParse({ cursor, asOf: "2025-04-01T03:00:00+03:00" }).success,
    ).toBe(true);
    const other = matchGridQuerySchema.safeParse({ cursor, asOf: "2025-04-01T00:00:01Z" });
    expect(other.error?.issues.map((issue) => issue.path[0])).toEqual(["asOf"]);
  });

  it("takes a before cursor like a cursor, but never both", () => {
    expect(matchGridQuerySchema.parse({ before: cursor }).before).toEqual(
      matchGridCursorSchema.parse(cursor),
    );
    const other = matchGridQuerySchema.safeParse({ before: cursor, asOf: "2025-04-01T00:00:01Z" });
    expect(other.error?.issues.map((issue) => issue.path[0])).toEqual(["asOf"]);
    const both = matchGridQuerySchema.safeParse({ cursor, before: cursor });
    expect(both.error?.issues.map((issue) => issue.path[0])).toEqual(["before"]);
  });
});

describe.each([
  ["matchGridQuerySchema", matchGridQuerySchema],
  ["matchSummaryQuerySchema", matchSummaryQuerySchema],
] as const)("a twins search in %s", (_, schema) => {
  const oneXTwo = { home: "2,1", draw: "3.4", away: "3.2" };

  it("compares 1X2 when it names no markets", () => {
    const query = schema.parse({ mode: "twins", ...oneXTwo });
    expect(query).toMatchObject({ mode: "twins", home: "2.1" });
    expect(twinMarketsOf(query)).toEqual(["home", "draw", "away"]);
  });

  it("takes the markets it names, comma-separated", () => {
    const query = schema.parse({
      mode: "twins",
      markets: "over2_5, home",
      home: "2.1",
      over2_5: "1.9",
    });
    expect(twinMarketsOf(query)).toEqual(["over2_5", "home"]);
  });

  it("is no twins search without mode=twins", () => {
    expect(twinMarketsOf(schema.parse({ home: "2.1" }))).toBeUndefined();
    expect(twinMarketsOf(schema.parse({ mode: "corridor", home: "2.1" }))).toBeUndefined();
  });

  it.each([
    [{ mode: "twins", home: "2.1", draw: "3.4" }, ["away"]],
    [{ mode: "twins" }, ["home", "draw", "away"]],
    [{ mode: "twins", ...oneXTwo, over2_5: "1.9" }, ["over2_5"]],
    [{ mode: "twins", markets: "home", ...oneXTwo }, ["draw", "away"]],
    [{ markets: "home", home: "2.1" }, ["markets"]],
    [{ mode: "twins", markets: "home,home", home: "2.1" }, ["markets"]],
    [{ mode: "twins", markets: "", home: "2.1" }, ["markets"]],
    [{ mode: "twins", markets: "winner", home: "2.1" }, ["markets"]],
    [{ mode: "exact", ...oneXTwo }, ["mode"]],
  ])("refuses %j, naming %j", (input, fields) => {
    const result = schema.safeParse(input);
    expect(result.success).toBe(false);
    expect(new Set(result.error?.issues.map((issue) => issue.path[0]))).toEqual(new Set(fields));
  });
});
