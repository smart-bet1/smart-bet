import { describe, expect, it } from "vitest";
import { matchGridCursor, matchGridCursorSchema, matchGridQuerySchema } from "./matches.ts";

const id = "0b9c6b8e-3f0a-4c1e-9d2b-7a5e1f2c3d4e";

describe("matchGridQuerySchema", () => {
  it("reads a comma as the decimal point of an odds filter", () => {
    const query = matchGridQuerySchema.parse({ home: "2,1", over2_5: " 1.95 " });
    expect(query).toMatchObject({ home: "2.1", over2_5: "1.95" });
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
  it("round-trips the last row's kickoff and ID", () => {
    const cursor = matchGridCursor({ kickoffAt: "2025-03-01T18:00:00.000Z", id });
    expect(matchGridCursorSchema.parse(cursor)).toEqual({
      kickoffAt: new Date("2025-03-01T18:00:00.000Z"),
      id,
    });
  });
});
